import { assertNever } from '../../lib/assertNever';
import { WidgetSpecSchema, type WidgetSpec } from '../../protocol/widgetSchemas';
import type { ReducerContext, ReducerResult } from '../context';
import { promptFor, type ManualAction, type Targets } from '../segments/manual';
import {
	allTags,
	asPicture,
	asPlayer,
	asSubject,
	asTag,
	checkOngoing,
	evaluate,
	fireEvent,
	nameOf,
	nextWake,
	pressButton,
	runDue,
	setRules,
	getData,
	toData,
	toList,
	toNumber,
	type Effect,
	type EvalEnv,
	type Expr,
	type Rule,
	type ScriptContext,
	type ScriptEvent,
	type ScriptHost,
	type ScriptWidget,
} from '../script';
import { addEntry, record, rewind } from './history';
import { addPicture } from './pictures';
import { applyProgramme } from '../programme/convert';
import type { Programme } from '../programme/schema';
import { resolveWidget, controlPressed } from '../widget/resolve';
import { playerMatches, reduceCore, withUndo, type CoreAction } from './reducer';
import type { GameState, RosterPlayer } from './state';
import { matchesPattern } from './tags';

/**
 * The game as the host runs it: host and player actions (`reduceCore`), with
 * rules reacting around them (docs/design.md, "Rules (scripting)").
 */
export type GameAction =
	| CoreAction
	/** The players in the room changed (from the host's membership). */
	| { type: 'roster'; players: readonly RosterPlayer[] }
	/** Replace the rules (from the rules editor). Not undone with play: see `programme/setup.ts`. */
	| { type: 'set-rules'; rules: readonly Rule[] }
	/** The host pressed a rule's button. */
	| { type: 'press'; rule: string }
	/** The host's timer: judge buzzers, resume waiting rules. */
	| { type: 'tick' }
	/** Set the game up from a programme, keeping the players and what's showing. Not undoable. */
	| { type: 'load-programme'; programme: Programme }
	/** Change parts of the programme behind this game. Not undone with play: see `programme/setup.ts`. */
	| { type: 'edit-programme'; change: ProgrammeChange }
	/** The host used a control in one of the programme's widgets. */
	| { type: 'use-control'; widget: string; id: string; value?: string }
	/** Several host actions as one step to undo: what the assistant proposes to a live game. */
	| { type: 'fix'; label: string; actions: readonly HostFix[] }
	/** Show everyone the recap (at a page, on shared screens), or put it away. */
	| { type: 'recap'; show: boolean; page?: number }
	/** Leave a line out of the recap, or put it back. */
	| { type: 'omit'; entry: number; omit: boolean }
	/** Start the history again, for a new game with the same people. */
	| { type: 'clear-history' };

/** What a host can do to a game directly, short of undoing or answering for players. */
export type HostFix =
	| Exclude<CoreAction, { type: 'undo' | 'manual' }>
	| {
			type: 'manual';
			action: Extract<ManualAction, { type: 'push' | 'clear' | 'lock' | 'rearm' }>;
	  };

export type ProgrammeChange = Partial<
	Pick<
		GameState,
		'tables' | 'widgets' | 'settings' | 'guide' | 'layout' | 'admin' | 'screen' | 'recording'
	>
> & { rules?: readonly Rule[] };

function applyChange(state: GameState, { rules, ...parts }: ProgrammeChange): GameState {
	return { ...state, ...parts, ...(rules && { script: setRules(state.script, rules) }) };
}

export interface GameContext extends ReducerContext {
	/** In [0, 1). The engine has no randomness of its own. */
	random: () => number;
}

function minWake(a: number | undefined, b: number | undefined): number | undefined {
	if (a === undefined) return b;
	if (b === undefined) return a;
	return Math.min(a, b);
}

/** Apply a core action without an undo entry: rules' changes aren't host actions. */
function applyQuietly(
	state: GameState,
	action: CoreAction,
	ctx: ReducerContext,
): ReducerResult<GameState> {
	const result = reduceCore(state, action, ctx);
	return { ...result, state: { ...result.state, undo: state.undo } };
}

function text(expr: Expr | null, env: EvalEnv, max: number): string {
	return expr === null ? '' : nameOf(evaluate(expr, env), env.world).slice(0, max);
}

function buildWidget(widget: ScriptWidget, env: EvalEnv): WidgetSpec | string {
	let spec: unknown;
	switch (widget.kind) {
		case 'text': {
			const title = text(widget.title, env, 80);
			spec = { kind: 'text', body: text(widget.body, env, 500), ...(title && { title }) };
			break;
		}
		case 'buzzer': {
			const label = text(widget.label, env, 300);
			spec = { kind: 'buzzer', ...(label && { label }) };
			break;
		}
		case 'text-input':
			spec = {
				kind: 'text-input',
				prompt: text(widget.prompt, env, 300),
				maxLength: widget.maxLength,
			};
			break;
		case 'choice': {
			const options = widget.options.map((o) => text(o, env, 80)).filter((o) => o !== '');
			if (options.length < 2) return 'A choice needs at least two options';
			spec = { kind: 'choice', prompt: text(widget.prompt, env, 300), options };
			break;
		}
		case 'flash':
			spec = { kind: 'flash', color: widget.color, pattern: 'solid' };
			break;
		case 'number-input': {
			const unit = text(widget.unit, env, 12);
			spec = {
				kind: 'number-input',
				prompt: text(widget.prompt, env, 300),
				...(unit && { unit }),
			};
			break;
		}
		case 'drawing':
			spec = { kind: 'drawing', prompt: text(widget.prompt, env, 300) };
			break;
		case 'picture': {
			const picture = asPicture(evaluate(widget.picture, env));
			if (picture === null) return "There's no drawing to show";
			const caption = text(widget.caption, env, 300);
			spec = { kind: 'picture', picture, ...(caption && { caption }) };
			break;
		}
		case 'custom':
			spec = { kind: 'custom', widget: widget.widget };
			break;
		default:
			return assertNever(widget);
	}
	const parsed = WidgetSpecSchema.safeParse(spec);
	return parsed.success ? parsed.data : 'That prompt could not be shown';
}

function targetsOf(effect: Extract<Effect, { do: 'show' }>, env: EvalEnv): Targets {
	switch (effect.to.kind) {
		case 'everyone':
			return 'all';
		case 'screens':
			return 'screens';
		case 'selector':
			return { selector: effect.to.selector };
		case 'players':
			return toList(evaluate(effect.to.of, env)).flatMap((v) => {
				const id = asPlayer(v);
				return id === null ? [] : [id];
			});
		default:
			return assertNever(effect.to);
	}
}

/** Carry out a rule's effect as core actions. */
function perform(
	state: GameState,
	effect: Effect,
	env: EvalEnv,
	ctx: ScriptContext,
): { state: GameState; wakeAt?: number; error?: string } {
	const ev = (e: Expr) => evaluate(e, env);
	const apply = (action: CoreAction) => applyQuietly(state, action, ctx);
	switch (effect.do) {
		case 'set':
		case 'add': {
			const subject = asSubject(ev(effect.of));
			if (subject === null)
				return { state, error: `Can't store ${effect.key}: not a player, tag or the game` };
			const value =
				effect.do === 'set'
					? toData(ev(effect.value))
					: toNumber(getData(state, subject, effect.key)) + toNumber(ev(effect.amount));
			return apply({ type: 'set-data', subject, key: effect.key, value });
		}
		case 'give-tag':
		case 'remove-tag': {
			const holder = asSubject(ev(effect.do === 'give-tag' ? effect.to : effect.from));
			const tag = asTag(ev(effect.tag));
			if (tag === null) return { state, error: 'Not a tag name' };
			if (holder === null || holder === 'game' || 'row' in holder)
				return { state, error: 'Only players and tags can have tags' };
			return apply({ type: 'tag', on: holder, tag, add: effect.do === 'give-tag' });
		}
		case 'move-to': {
			const player = asPlayer(ev(effect.player));
			const tag = asTag(ev(effect.tag));
			if (player === null) return { state, error: 'Move to: not a player' };
			if (tag === null) return { state, error: 'Move to: not a tag name' };
			return apply({ type: 'move-to', player, tag });
		}
		case 'deal': {
			const players = toList(ev(effect.players)).flatMap((v) => {
				const id = asPlayer(v);
				return id === null ? [] : [id];
			});
			const tags = allTags(state).filter((t) => matchesPattern(t, effect.into));
			if (tags.length === 0) return { state, error: `No tags match ${effect.into}` };
			// Fisher–Yates, with the context's randomness.
			const order = [...players];
			for (let i = order.length - 1; i > 0; i--) {
				const j = Math.floor(ctx.random() * (i + 1));
				const a = order[i];
				const b = order[j];
				if (a !== undefined && b !== undefined) {
					order[i] = b;
					order[j] = a;
				}
			}
			let next = state;
			order.forEach((player, i) => {
				const tag = tags[i % tags.length];
				if (tag !== undefined)
					next = applyQuietly(next, { type: 'move-to', player, tag }, ctx).state;
			});
			return { state: next };
		}
		case 'show': {
			const widget = buildWidget(effect.widget, env);
			if (typeof widget === 'string') return { state, error: widget };
			const targets = targetsOf(effect, env);
			return apply({
				type: 'manual',
				action: { type: effect.stage ? 'stage' : 'push', widget, targets },
			});
		}
		case 'publish':
			return apply({ type: 'manual', action: { type: 'publish' } });
		case 'clear-screens':
			return apply({ type: 'manual', action: { type: 'clear' } });
		case 'record': {
			const line = text(effect.text, env, 600);
			const picture = effect.picture === null ? null : asPicture(evaluate(effect.picture, env));
			if (line === '' && picture === null) return { state };
			return {
				state: {
					...state,
					history: addEntry(state.history, {
						kind: effect.style,
						text: line,
						secret: effect.secret,
						...(picture !== null && { picture }),
					}),
				},
			};
		}
		case 'recap':
			return { state: showRecap(state, effect.show) };
		case 'rearm-buzzers': {
			let next = state;
			for (const p of state.manual.prompts) {
				if (p.widget.kind !== 'buzzer') continue;
				next = applyQuietly(
					next,
					{ type: 'manual', action: { type: 'rearm', promptId: p.id } },
					ctx,
				).state;
			}
			return { state: next };
		}
		case 'lock-answers': {
			let next = state;
			for (const p of state.manual.prompts) {
				next = applyQuietly(
					next,
					{ type: 'manual', action: { type: 'lock', promptId: p.id } },
					ctx,
				).state;
			}
			return { state: next };
		}
		default:
			return assertNever(effect);
	}
}

export const scriptHost: ScriptHost<GameState> = {
	world: (state) => state,
	script: (state) => state.script,
	withScript: (state, script) => ({ ...state, script }),
	perform,
};

/** What players did in a core action that rules can react to. */
function eventsOf(before: GameState, after: GameState, action: CoreAction): ScriptEvent[] {
	const events: ScriptEvent[] = [];
	for (const prompt of after.manual.prompts) {
		const old = before.manual.prompts.find((p) => p.id === prompt.id);
		const winner = prompt.buzz.winner;
		if (winner !== null && old?.buzz.winner !== winner)
			events.push({ on: 'buzzed', player: winner });
	}
	if (action.type === 'manual' && action.action.type === 'input') {
		const { from, promptId } = action.action;
		const prompt = after.manual.prompts.find((p) => p.id === promptId);
		const response = prompt?.responses[from];
		const old = before.manual.prompts.find((p) => p.id === promptId)?.responses[from];
		if (prompt && response && response !== old) {
			if (response.kind === 'text' || response.kind === 'number')
				events.push({ on: 'answered', player: from, value: response.value });
			if (response.kind === 'picture')
				events.push({ on: 'answered', player: from, value: { picture: response.picture } });
			if (response.kind === 'choice' && prompt.widget.kind === 'choice') {
				events.push({
					on: 'answered',
					player: from,
					value: prompt.widget.options[response.index] ?? null,
				});
			}
		}
	}
	return events;
}

/** The event for a player using a control in the custom widget they're being shown. */
function controlUsed(state: GameState, action: ManualAction): ScriptEvent | null {
	if (action.type !== 'input' || action.input.kind !== 'control') return null;
	const prompt = promptFor(state.manual, action.from, (id, selector) =>
		playerMatches(state, id, selector),
	);
	if (!prompt || prompt.id !== action.promptId || prompt.locked) return null;
	const { widget } = prompt;
	const def =
		widget.kind === 'custom' ? state.widgets.find((w) => w.id === widget.widget) : undefined;
	if (!def) return null;
	const { id, value } = action.input;
	const use = controlPressed(resolveWidget(def, action.from, state), id, value);
	return use && { on: 'control', player: action.from, name: use.name, value: use.value };
}

function snapshot(state: GameState, label: string): GameState {
	return withUndo(state, {
		label,
		restore: 'snapshot',
		tags: state.tags,
		tagNames: state.tagNames,
		tagDefs: state.tagDefs,
		data: state.data,
		privateKeys: state.privateKeys,
		prompts: state.manual.prompts,
		staged: state.manual.staged,
		threads: state.script.threads,
	});
}

/**
 * Apply an action while a game is being set up, with nobody playing: rules
 * are only being written, so none run, and there's no play to undo.
 */
export function reduceSetup(state: GameState, action: GameAction, ctx: ReducerContext): GameState {
	switch (action.type) {
		case 'set-rules':
			return { ...state, script: setRules(state.script, action.rules) };
		case 'load-programme':
			return applyProgramme(state, action.programme);
		case 'edit-programme':
			return applyChange(state, action.change);
		case 'roster':
		case 'press':
		case 'tick':
		case 'use-control':
		case 'fix':
		case 'recap':
		case 'omit':
		case 'clear-history':
			return state;
		case 'manual':
		case 'create-tag':
		case 'delete-tag':
		case 'define-tag':
		case 'tag':
		case 'move-to':
		case 'make-teams':
		case 'award':
		case 'set-data':
		case 'delete-data':
		case 'set-private':
		case 'undo':
			return { ...reduceCore(state, action, ctx).state, undo: [] };
		default:
			return assertNever(action);
	}
}

function showRecap(state: GameState, show: boolean, page = 0): GameState {
	return { ...state, history: { ...state.history, showing: show ? { page } : null } };
}

/**
 * Apply an action, let rules react, and write down what happened.
 */
export function reduceGame(
	state: GameState,
	action: GameAction,
	ctx: GameContext,
): ReducerResult<GameState> {
	if (action.type === 'recap') return { state: showRecap(state, action.show, action.page) };
	if (action.type === 'omit') {
		const entries = state.history.entries.map((e) =>
			e.id === action.entry ? { ...e, omitted: action.omit } : e,
		);
		return { state: { ...state, history: { ...state.history, entries } } };
	}
	if (action.type === 'clear-history')
		return { state: { ...state, history: { ...state.history, entries: [], showing: null } } };

	if (action.type === 'manual' && action.action.type === 'input') {
		const { input } = action.action;
		if (input.kind === 'drawing') {
			const kept = addPicture(state, input.drawing);
			const picture = { kind: 'picture', picture: kept.id } as const;
			const result = reduceGame(
				kept.state,
				{ ...action, action: { ...action.action, input: picture } },
				ctx,
			);
			// Not an answer to anything they're being asked: nothing to keep.
			return result.state === kept.state ? { state } : result;
		}
	}

	const result = react(state, action, ctx);
	if (result.state === state) return result;
	if (action.type === 'undo') {
		const mark = state.undo.at(-1)?.history;
		return mark === undefined
			? result
			: { ...result, state: { ...result.state, history: rewind(result.state.history, mark) } };
	}
	return { ...result, state: record(state, result.state) };
}

/** Apply an action, then let rules react: events, resumed waits, ongoing conditions. */
function react(
	state: GameState,
	action: Exclude<GameAction, { type: 'recap' | 'omit' | 'clear-history' }>,
	ctx: GameContext,
): ReducerResult<GameState> {
	const sctx: ScriptContext = { now: ctx.now, random: ctx.random };
	let next: GameState;
	let wakeAt: number | undefined;
	const events: ScriptEvent[] = [];

	switch (action.type) {
		case 'roster': {
			const ids = new Set(action.players.map((p) => p.userId));
			const had = new Set(state.roster.map((p) => p.userId));
			for (const p of action.players)
				if (!had.has(p.userId)) events.push({ on: 'joined', player: p.userId });
			for (const p of state.roster)
				if (!ids.has(p.userId)) events.push({ on: 'left', player: p.userId });
			const same =
				events.length === 0 &&
				action.players.every(
					(p, i) => state.roster[i]?.name === p.name && state.roster[i].userId === p.userId,
				);
			if (same) return { state };
			next = { ...state, roster: action.players };
			break;
		}
		case 'set-rules':
			next = { ...state, script: setRules(state.script, action.rules) };
			break;
		case 'load-programme':
			next = applyProgramme(state, action.programme);
			break;
		case 'edit-programme':
			next = applyChange(state, action.change);
			break;
		case 'use-control': {
			const def = state.widgets.find((w) => w.id === action.widget);
			const use = def && controlPressed(resolveWidget(def, null, state), action.id, action.value);
			if (!use) return { state };
			next = snapshot(state, use.label.slice(0, 30) || use.name);
			events.push({ on: 'control', player: null, name: use.name, value: use.value });
			break;
		}
		case 'fix': {
			const start = snapshot(state, action.label);
			next = start;
			for (const fix of action.actions)
				next = { ...reduceCore(next, fix, ctx).state, undo: start.undo };
			break;
		}
		case 'press': {
			const rule = state.script.rules.find((r) => r.id === action.rule);
			if (!rule) return { state };
			const result = pressButton(snapshot(state, rule.name), scriptHost, action.rule, sctx);
			next = result.state;
			wakeAt = result.wakeAt;
			break;
		}
		case 'tick': {
			const judged = reduceCore(state, { type: 'manual', action: { type: 'tick' } }, ctx);
			events.push(...eventsOf(state, judged.state, { type: 'manual', action: { type: 'tick' } }));
			const resumed = runDue(judged.state, scriptHost, sctx);
			next = resumed.state;
			wakeAt = minWake(judged.wakeAt, resumed.wakeAt);
			break;
		}
		case 'manual':
		case 'create-tag':
		case 'delete-tag':
		case 'define-tag':
		case 'tag':
		case 'move-to':
		case 'make-teams':
		case 'award':
		case 'set-data':
		case 'delete-data':
		case 'set-private':
		case 'undo': {
			const used = action.type === 'manual' ? controlUsed(state, action.action) : null;
			if (used) {
				events.push(used);
				next = state;
				break;
			}
			const result = reduceCore(state, action, ctx);
			if (result.state === state) return result;
			events.push(...eventsOf(state, result.state, action));
			next = result.state;
			wakeAt = result.wakeAt;
			break;
		}
		default:
			return assertNever(action);
	}

	for (const event of events) {
		const result = fireEvent(next, scriptHost, event, sctx);
		next = result.state;
		wakeAt = minWake(wakeAt, result.wakeAt);
	}
	const ongoing = checkOngoing(next, scriptHost, sctx);
	next = ongoing.state;
	wakeAt = minWake(minWake(wakeAt, ongoing.wakeAt), nextWake(next.script));
	return wakeAt === undefined ? { state: next } : { state: next, wakeAt };
}
