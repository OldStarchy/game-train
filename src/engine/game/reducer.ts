import { assertNever } from '../../lib/assertNever';
import type { UserId } from '../../protocol/topics';
import type { ReducerContext, ReducerResult } from '../context';
import { manualUndoLabel, reduceManual, type ManualAction } from '../segments/manual';
import { matchesSelector } from './selector';
import {
	MAX_UNDO,
	subjectKey,
	type DataValue,
	type GameState,
	type Subject,
	type UndoEntry,
} from './state';
import {
	deleteTag,
	effectiveTags,
	moveTo,
	setPlayerTag,
	setTagTag,
	type TagDefinition,
	type TagName,
	type TagPattern,
} from './tags';

/** Host and player actions on the game itself (rules run around them; see `play.ts`). */
export type CoreAction =
	/** Anything for the current round type. */
	| { type: 'manual'; action: ManualAction }
	// Tags (host)
	/** Create a tag, optionally with its rules for who can see it. */
	| { type: 'create-tag'; name: TagName; definition?: TagDefinition }
	| { type: 'delete-tag'; name: TagName }
	| { type: 'define-tag'; pattern: TagPattern; definition: TagDefinition }
	| { type: 'tag'; on: { player: UserId } | { tag: TagName }; tag: TagName; add: boolean }
	/** Give a player a tag, removing their other tags in its scope (switching teams). */
	| { type: 'move-to'; player: UserId; tag: TagName }
	/** Create `team::<name>` tags, visible to everyone. */
	| { type: 'make-teams'; names: readonly string[] }
	// Game data (host)
	/** Add points to one or more subjects' `score`, as one undoable step. */
	| { type: 'award'; subjects: readonly Subject[]; points: number; label?: string }
	| { type: 'set-data'; subject: Subject; key: string; value: DataValue; label?: string }
	| { type: 'delete-data'; subject: Subject; key: string }
	/** Mark a data key host-only (or not), for every subject. */
	| { type: 'set-private'; key: string; private: boolean }
	| { type: 'undo' };

/** Whether a player matches a selector, by their full effective tags (host-side). */
export function playerMatches(state: GameState, userId: UserId, selector: string): boolean {
	return matchesSelector(selector, { tags: effectiveTags(state.tags, userId), playerId: userId });
}

/** Apply one host or player action, recording an undo entry for host actions. */
export function reduceCore(
	state: GameState,
	action: CoreAction,
	ctx: ReducerContext,
): ReducerResult<GameState> {
	switch (action.type) {
		case 'manual': {
			const result = reduceManual(state.manual, action.action, {
				...ctx,
				matches: (userId, selector) => playerMatches(state, userId, selector),
			});
			if (result.state === state.manual) return { state };
			const label = manualUndoLabel(action.action);
			const before = state.manual;
			const base =
				label === null
					? state
					: withUndo(state, {
							label,
							restore: 'screens',
							prompts: before.prompts,
							touched: before.prompts
								.filter((p) => !result.state.prompts.includes(p))
								.map((p) => p.id),
							staged: before.staged,
						});
			return {
				state: { ...base, manual: result.state },
				...(result.wakeAt !== undefined && { wakeAt: result.wakeAt }),
			};
		}

		case 'create-tag':
			if (state.tagNames.includes(action.name)) return { state };
			return {
				state: {
					...tagsUndo(state, `create ${action.name}`),
					tagNames: [...state.tagNames, action.name],
					...(action.definition && {
						tagDefs: { ...state.tagDefs, [action.name]: action.definition },
					}),
				},
			};

		case 'delete-tag':
			return {
				state: {
					...tagsUndo(state, `delete ${action.name}`),
					tags: deleteTag(state.tags, action.name),
					tagNames: state.tagNames.filter((t) => t !== action.name),
					tagDefs: withoutKey(state.tagDefs, action.name),
				},
			};

		case 'define-tag':
			return {
				state: {
					...tagsUndo(state, `define ${action.pattern}`),
					tagDefs: { ...state.tagDefs, [action.pattern]: action.definition },
				},
			};

		case 'tag': {
			const graph =
				'player' in action.on
					? setPlayerTag(state.tags, action.on.player, action.tag, action.add)
					: setTagTag(state.tags, action.on.tag, action.tag, action.add);
			// Refused: it would make a tag imply itself.
			if (graph === null) return { state };
			return {
				state: {
					...tagsUndo(state, `${action.add ? 'add' : 'remove'} ${action.tag}`),
					tags: graph,
					tagNames: known(state.tagNames, action.tag),
				},
			};
		}

		case 'move-to':
			return {
				state: {
					...tagsUndo(state, `move to ${action.tag}`),
					tags: moveTo(state.tags, action.player, action.tag),
					tagNames: known(state.tagNames, action.tag),
				},
			};

		case 'make-teams': {
			let names = state.tagNames;
			for (const n of action.names) names = known(names, `team::${n}`);
			return {
				state: {
					...tagsUndo(state, 'make teams'),
					tagNames: names,
					tagDefs: { 'team::*': { visibility: 'everyone' }, ...state.tagDefs },
				},
			};
		}

		case 'award': {
			if (action.points === 0 || action.subjects.length === 0) return { state };
			let data = state.data;
			for (const key of new Set(action.subjects.map(subjectKey))) {
				const current = data[key]?.score;
				const score = (typeof current === 'number' ? current : 0) + action.points;
				data = setEntry(data, key, 'score', score);
			}
			const label = action.label ?? `${action.points > 0 ? '+' : ''}${action.points}`;
			return { state: { ...dataUndo(state, label), data } };
		}

		case 'set-data':
			return {
				state: {
					...dataUndo(state, action.label ?? `set ${action.key}`),
					data: setEntry(state.data, subjectKey(action.subject), action.key, action.value),
				},
			};

		case 'delete-data': {
			const key = subjectKey(action.subject);
			const entries = state.data[key];
			if (!entries || !(action.key in entries)) return { state };
			const rest = withoutKey(entries, action.key);
			const data =
				Object.keys(rest).length === 0
					? withoutKey(state.data, key)
					: { ...state.data, [key]: rest };
			return { state: { ...dataUndo(state, `delete ${action.key}`), data } };
		}

		case 'set-private': {
			const has = state.privateKeys.includes(action.key);
			if (has === action.private) return { state };
			return {
				state: {
					...dataUndo(state, `${action.private ? 'hide' : 'show'} ${action.key}`),
					privateKeys: action.private
						? [...state.privateKeys, action.key]
						: state.privateKeys.filter((k) => k !== action.key),
				},
			};
		}

		case 'undo': {
			const entry = state.undo.at(-1);
			if (!entry) return { state };
			const undo = state.undo.slice(0, -1);
			switch (entry.restore) {
				case 'screens':
					return {
						state: { ...state, undo, manual: restoreScreens(state.manual, entry) },
					};
				case 'data':
					return {
						state: { ...state, undo, data: entry.data, privateKeys: entry.privateKeys },
					};
				case 'tags':
					return {
						state: {
							...state,
							undo,
							tags: entry.tags,
							tagNames: entry.tagNames,
							tagDefs: entry.tagDefs,
						},
					};
				case 'snapshot':
					return {
						state: {
							...state,
							undo,
							tags: entry.tags,
							tagNames: entry.tagNames,
							tagDefs: entry.tagDefs,
							data: entry.data,
							privateKeys: entry.privateKeys,
							manual: restoreScreens(state.manual, {
								...entry,
								restore: 'screens',
								touched: entry.prompts.map((p) => p.id),
							}),
							script: { ...state.script, threads: entry.threads },
						},
					};
				default:
					return assertNever(entry);
			}
		}

		default:
			return assertNever(action);
	}
}

/**
 * Put back what was showing before a host action. Undo never reverts
 * players' input, so answers given since are kept on restored prompts.
 */
function restoreScreens(
	manual: GameState['manual'],
	entry: Extract<UndoEntry, { restore: 'screens' }>,
): GameState['manual'] {
	const current = new Map(manual.prompts.map((p) => [p.id, p]));
	const prompts = entry.prompts.map((p) => {
		const now = current.get(p.id);
		if (!now) return p;
		if (!entry.touched.includes(p.id)) return now;
		return { ...p, responses: { ...p.responses, ...now.responses } };
	});
	return { ...manual, prompts, staged: entry.staged };
}

export function withUndo(state: GameState, entry: UndoEntry): GameState {
	return {
		...state,
		undo: [...state.undo, { ...entry, history: state.history.next }].slice(-MAX_UNDO),
	};
}

function tagsUndo(state: GameState, label: string): GameState {
	return withUndo(state, {
		label,
		restore: 'tags',
		tags: state.tags,
		tagNames: state.tagNames,
		tagDefs: state.tagDefs,
	});
}

function dataUndo(state: GameState, label: string): GameState {
	return withUndo(state, {
		label,
		restore: 'data',
		data: state.data,
		privateKeys: state.privateKeys,
	});
}

function known(names: readonly TagName[], tag: TagName): readonly TagName[] {
	return names.includes(tag) ? names : [...names, tag];
}

function setEntry(
	data: GameState['data'],
	subject: string,
	key: string,
	value: DataValue,
): GameState['data'] {
	return { ...data, [subject]: { ...data[subject], [key]: value } };
}

function withoutKey<T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> {
	const out: Record<string, T> = {};
	for (const [k, v] of Object.entries(record)) if (k !== key) out[k] = v;
	return out;
}

/** A player's score. */
export function scoreOf(state: GameState, subject: Subject): number {
	const v = state.data[subjectKey(subject)]?.score;
	return typeof v === 'number' ? v : 0;
}
