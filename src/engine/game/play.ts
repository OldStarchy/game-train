import { assertNever } from '../../lib/assertNever';
import { WidgetSpecSchema, type WidgetSpec } from '../../protocol/widgetSchemas';
import type { ReducerContext, ReducerResult } from '../context';
import type { Targets } from '../segments/manual';
import {
	allTags,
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
import { applyProgramme } from '../programme/convert';
import type { Programme } from '../programme/schema';
import { reduceCore, withUndo, type CoreAction } from './reducer';
import { subjectKey, type GameState, type RosterPlayer } from './state';
import { matchesPattern } from './tags';

/**
 * The game as the host runs it: host and player actions (`reduceCore`), with
 * rules reacting around them (docs/design.md, "Rules (scripting)").
 */
export type GameAction =
	| CoreAction
	/** The players in the room changed (from the host's membership). */
	| { type: 'roster'; players: readonly RosterPlayer[] }
	/** Replace the rules (from the rules editor). Not undoable: it's authoring, not play. */
	| { type: 'set-rules'; rules: readonly Rule[] }
	/** The host pressed a rule's button. */
	| { type: 'press'; rule: string }
	/** The host's timer: judge buzzers, resume waiting rules. */
	| { type: 'tick' }
	/** Set the game up from a programme, keeping the players and what's showing. Not undoable. */
	| { type: 'load-programme'; programme: Programme };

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
			const label = text(widget.label, env, 80);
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
					: toNumber(state.data[subjectKey(subject)]?.[effect.key] ?? null) +
						toNumber(ev(effect.amount));
			return apply({ type: 'set-data', subject, key: effect.key, value });
		}
		case 'give-tag':
		case 'remove-tag': {
			const holder = asSubject(ev(effect.do === 'give-tag' ? effect.to : effect.from));
			const tag = asTag(ev(effect.tag));
			if (tag === null) return { state, error: 'Not a tag name' };
			if (holder === null || holder === 'game')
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
			if (response.kind === 'text')
				events.push({ on: 'answered', player: from, value: response.value });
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

/** Apply an action, then let rules react: events, resumed waits, ongoing conditions. */
export function reduceGame(
	state: GameState,
	action: GameAction,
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
