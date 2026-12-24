import { assertNever } from '../../../lib/assertNever';
import type { UserId } from '../../../protocol/topics';
import type { WidgetInput, WidgetSpec } from '../../../protocol/widgetSchemas';
import type { ReducerContext, ReducerResult } from '../../context';
import {
	covers,
	emptyBuzz,
	promptFor,
	type BuzzPress,
	type ManualSettings,
	type ManualState,
	type Prompt,
	type SelectorMatcher,
	type Targets,
} from './state';

/** Manual mode needs the game to resolve tag selectors. */
export interface ManualContext extends ReducerContext {
	matches: SelectorMatcher;
}

/** Input as the game passes it on: a drawing has been kept, and goes by its id. */
export type PromptInput = WidgetInput | { kind: 'picture'; picture: string };

export type ManualAction =
	// Host actions on what's showing
	/** Show a prompt now. Older prompts it fully hides are dropped. */
	| { type: 'push'; widget: WidgetSpec; targets: Targets }
	/**
	 * Change a live prompt (e.g. fix a typo) without starting a new one:
	 * answers, drafts on players' devices and buzzes are kept. Must be the same
	 * widget kind.
	 */
	| { type: 'update'; promptId: number; widget: WidgetSpec; targets: Targets }
	/** Take one prompt down, or everything if no id is given. */
	| { type: 'clear'; promptId?: number }
	| { type: 'lock'; promptId: number }
	/** Clear buzzes and re-open; the current winner (if any) is kept out. */
	| { type: 'rearm'; promptId: number }
	// Host actions on the next scene
	| { type: 'stage'; widget: WidgetSpec; targets: Targets }
	| { type: 'update-staged'; stagedId: number; widget: WidgetSpec; targets: Targets }
	| { type: 'unstage'; stagedId: number }
	/** Replace everything showing with the staged prompts, all at once. */
	| { type: 'publish' }
	| { type: 'settings'; settings: Partial<ManualSettings> }
	// From devices and the clock
	| { type: 'input'; from: UserId; promptId: number; input: PromptInput; receivedAt: number }
	| { type: 'tick' };

/**
 * The undo label for a host action that changes what's showing or staged, or
 * null for actions that aren't undone (player input, ticks, settings). The
 * game keeps the undo stack.
 */
export function manualUndoLabel(action: ManualAction): string | null {
	switch (action.type) {
		case 'push':
			return `show ${action.widget.kind}`;
		case 'update':
			return `edit ${action.widget.kind}`;
		case 'clear':
			return action.promptId === undefined ? 'clear screens' : 'clear prompt';
		case 'lock':
			return 'lock answers';
		case 'rearm':
			return 're-arm buzzers';
		case 'stage':
			return `stage ${action.widget.kind}`;
		case 'update-staged':
			return `edit staged ${action.widget.kind}`;
		case 'unstage':
			return 'unstage';
		case 'publish':
			return 'publish scene';
		case 'settings':
		case 'input':
		case 'tick':
			return null;
		default:
			return assertNever(action);
	}
}

function newPrompt(id: number, widget: WidgetSpec, targets: Targets, now: number): Prompt {
	return { id, widget, targets, openedAt: now, locked: false, responses: {}, buzz: emptyBuzz() };
}

/** Replace the live prompt `id`, if it exists. */
function withPrompt(
	state: ManualState,
	id: number,
	change: (prompt: Prompt) => Prompt | null,
): ManualState {
	const prompt = state.prompts.find((p) => p.id === id);
	if (!prompt) return state;
	const next = change(prompt);
	if (next === prompt) return state;
	return {
		...state,
		prompts:
			next === null
				? state.prompts.filter((p) => p.id !== id)
				: state.prompts.map((p) => (p.id === id ? next : p)),
	};
}

export function reduceManual(
	state: ManualState,
	action: ManualAction,
	ctx: ManualContext,
): ReducerResult<ManualState> {
	switch (action.type) {
		case 'push': {
			const prompt = newPrompt(state.nextPromptId, action.widget, action.targets, ctx.now);
			return {
				state: {
					...state,
					nextPromptId: state.nextPromptId + 1,
					prompts: [...state.prompts.filter((p) => !covers(action.targets, p.targets)), prompt],
				},
			};
		}

		case 'update':
			return {
				state: withPrompt(state, action.promptId, (prompt) =>
					prompt.widget.kind !== action.widget.kind
						? prompt
						: {
								...prompt,
								widget: action.widget,
								targets: action.targets,
								responses: compatibleResponses(action.widget, prompt.responses),
							},
				),
			};

		case 'clear':
			if (action.promptId === undefined) {
				return { state: state.prompts.length === 0 ? state : { ...state, prompts: [] } };
			}
			return { state: withPrompt(state, action.promptId, () => null) };

		case 'lock':
			return {
				state: withPrompt(state, action.promptId, (prompt) =>
					prompt.locked ? prompt : { ...prompt, locked: true },
				),
			};

		case 'rearm':
			return {
				state: withPrompt(state, action.promptId, (prompt) => {
					if (prompt.widget.kind !== 'buzzer') return prompt;
					const excluded = prompt.buzz.winner
						? [...prompt.buzz.excluded, prompt.buzz.winner]
						: prompt.buzz.excluded;
					return { ...prompt, locked: false, buzz: emptyBuzz(excluded) };
				}),
			};

		case 'stage':
			return {
				state: {
					...state,
					nextStagedId: state.nextStagedId + 1,
					staged: [
						...state.staged,
						{ id: state.nextStagedId, widget: action.widget, targets: action.targets },
					],
				},
			};

		case 'update-staged': {
			if (!state.staged.some((s) => s.id === action.stagedId)) return { state };
			return {
				state: {
					...state,
					staged: state.staged.map((s) =>
						s.id === action.stagedId ? { ...s, widget: action.widget, targets: action.targets } : s,
					),
				},
			};
		}

		case 'unstage':
			if (!state.staged.some((s) => s.id === action.stagedId)) return { state };
			return { state: { ...state, staged: state.staged.filter((s) => s.id !== action.stagedId) } };

		case 'publish': {
			if (state.staged.length === 0) return { state };
			let id = state.nextPromptId;
			const prompts = state.staged.map((s) => newPrompt(id++, s.widget, s.targets, ctx.now));
			return { state: { ...state, prompts, staged: [], nextPromptId: id } };
		}

		case 'settings':
			return { state: { ...state, settings: { ...state.settings, ...action.settings } } };

		case 'input':
			return applyInput(state, action, ctx);

		case 'tick':
			return judgeAll(state, ctx);

		default:
			return assertNever(action);
	}
}

function compatibleResponses(
	widget: WidgetSpec,
	responses: Prompt['responses'],
): Prompt['responses'] {
	const kept: Record<UserId, Prompt['responses'][string]> = {};
	for (const [userId, r] of Object.entries(responses)) {
		if (widget.kind === 'text-input' && r.kind === 'text') {
			kept[userId] = { kind: 'text', value: r.value.slice(0, widget.maxLength) };
		} else if (widget.kind === 'choice' && r.kind === 'choice') {
			if (r.index < widget.options.length) kept[userId] = r;
		} else if (widget.kind === 'number-input' && r.kind === 'number') {
			kept[userId] = r;
		} else if (widget.kind === 'drawing' && r.kind === 'picture') {
			kept[userId] = r;
		}
	}
	return kept;
}

function applyInput(
	state: ManualState,
	action: Extract<ManualAction, { type: 'input' }>,
	ctx: ManualContext,
): ReducerResult<ManualState> {
	// Only the prompt the player is being shown takes their input: stale,
	// hidden and locked prompts, and players who weren't asked, are ignored.
	const prompt = promptFor(state, action.from, ctx.matches);
	if (!prompt || prompt.id !== action.promptId || prompt.locked) return { state };

	const { input } = action;
	switch (input.kind) {
		case 'buzz': {
			if (prompt.widget.kind !== 'buzzer') return { state };
			const buzz = prompt.buzz;
			if (buzz.excluded.includes(action.from)) return { state };
			if (buzz.presses.some((p) => p.userId === action.from)) return { state };
			// Arrived after judging started or finished: recorded, but can't win.
			const late =
				buzz.winner !== null || (buzz.judgeAt !== null && action.receivedAt > buzz.judgeAt);
			// A claimed time can't be before the buzzer opened or after it arrived,
			// so a tampered device can't buzz "in the past".
			const at = state.settings.trustTimestamps
				? clamp(input.at, prompt.openedAt, action.receivedAt)
				: action.receivedAt;
			const press: BuzzPress = {
				userId: action.from,
				at,
				receivedAt: action.receivedAt,
				late,
				...(state.settings.trustTimestamps && input.error !== undefined && { error: input.error }),
			};
			const judgeAt = buzz.judgeAt ?? action.receivedAt + state.settings.buzzWindowMs;
			const next = withPrompt(state, prompt.id, () => ({
				...prompt,
				buzz: { ...buzz, presses: [...buzz.presses, press], judgeAt },
			}));
			// Judge immediately if the window has somehow already passed.
			if (buzz.winner === null && ctx.now >= judgeAt) return judgeAll(next, ctx);
			return buzz.winner === null ? { state: next, wakeAt: judgeAt } : { state: next };
		}
		case 'text':
			if (prompt.widget.kind !== 'text-input') return { state };
			return withResponse(state, prompt, action.from, {
				kind: 'text',
				value: input.value.slice(0, prompt.widget.maxLength),
			});
		case 'number':
			if (prompt.widget.kind !== 'number-input') return { state };
			return withResponse(state, prompt, action.from, { kind: 'number', value: input.value });
		case 'picture':
			if (prompt.widget.kind !== 'drawing') return { state };
			return withResponse(state, prompt, action.from, { kind: 'picture', picture: input.picture });
		case 'drawing':
			// The game keeps the drawing and passes on its id (see `play.ts`).
			return { state };
		case 'control':
			// Custom widgets' controls mean whatever the game's rules say (see `play.ts`).
			return { state };
		case 'choice':
			if (prompt.widget.kind !== 'choice' || input.index >= prompt.widget.options.length) {
				return { state };
			}
			return withResponse(state, prompt, action.from, { kind: 'choice', index: input.index });
		default:
			return assertNever(input);
	}
}

function withResponse(
	state: ManualState,
	prompt: Prompt,
	from: UserId,
	response: Prompt['responses'][string],
): ReducerResult<ManualState> {
	return {
		state: withPrompt(state, prompt.id, () => ({
			...prompt,
			responses: { ...prompt.responses, [from]: response },
		})),
	};
}

/** Judge every live buzzer whose window has passed; wake for the next one. */
function judgeAll(state: ManualState, ctx: ReducerContext): ReducerResult<ManualState> {
	let wakeAt: number | undefined;
	let next = state;
	for (const prompt of state.prompts) {
		const result = judge(prompt, ctx);
		if (result.wakeAt !== undefined) wakeAt = Math.min(wakeAt ?? Infinity, result.wakeAt);
		if (result.prompt !== prompt) next = withPrompt(next, prompt.id, () => result.prompt);
	}
	return wakeAt === undefined ? { state: next } : { state: next, wakeAt };
}

/** Award a buzz to the earliest press once its judging window has passed. */
function judge(prompt: Prompt, ctx: ReducerContext): { prompt: Prompt; wakeAt?: number } {
	if (prompt.widget.kind !== 'buzzer') return { prompt };
	const { buzz } = prompt;
	if (buzz.winner !== null || buzz.judgeAt === null) return { prompt };
	if (ctx.now < buzz.judgeAt) return { prompt, wakeAt: buzz.judgeAt };

	let best: BuzzPress | undefined;
	for (const p of buzz.presses) {
		if (p.late) continue;
		if (
			best === undefined ||
			p.at < best.at ||
			(p.at === best.at && p.receivedAt < best.receivedAt)
		) {
			best = p;
		}
	}
	if (best === undefined) return { prompt };
	return { prompt: { ...prompt, buzz: { ...buzz, winner: best.userId } } };
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(Math.max(value, min), max);
}
