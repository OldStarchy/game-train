import { assertNever } from '../../lib/assertNever';
import type { UserId } from '../../protocol/topics';
import type { DataValue } from '../game/state';
import {
	EVAL_BUDGET,
	evaluate,
	toBool,
	toList,
	toNumber,
	nameOf,
	type EvalEnv,
	type Value,
	type World,
} from './evaluate';
import type { Action, Rule } from './schema';
import type { Branch, Frame, LogEntry, ScriptState, Thread } from './state';

export {
	initialScriptState,
	type Frame,
	type LogEntry,
	type ScriptState,
	type Thread,
} from './state';

/**
 * The rule interpreter (docs/design.md, "Rules (scripting)"). A rule that
 * runs starts a thread; a thread runs until it finishes or waits, and a
 * waiting thread is plain data in game state, resumed by the host's wake-up
 * timer. Generic over the game state, which it reaches through `ScriptHost`.
 */

/** Steps a thread may take in one go before it's stopped as a runaway. */
export const MAX_STEPS = 2000;
export const MAX_THREADS = 100;
export const MAX_CALL_DEPTH = 16;
export const MAX_LOG = 100;
/** Rounds of ongoing rules triggering each other before giving up. */
const MAX_ONGOING_ROUNDS = 10;

type Outcome =
	{ kind: 'done' } | { kind: 'waiting'; until: number } | { kind: 'stopped'; why: string };

export interface ScriptContext {
	now: number;
	random: () => number;
}

/** An action that changes the game, as opposed to control flow. */
export type Effect = Exclude<
	Action,
	{ do: 'wait' | 'if' | 'for-each' | 'while' | 'abort' | 'call' | 'log' }
>;

/** How the interpreter reaches the game. */
export interface ScriptHost<S> {
	world: (state: S) => World;
	script: (state: S) => ScriptState;
	withScript: (state: S, script: ScriptState) => S;
	/** Carry out an effect. `error` explains an effect that couldn't be done. */
	perform: (
		state: S,
		effect: Effect,
		env: EvalEnv,
		ctx: ScriptContext,
	) => { state: S; wakeAt?: number; error?: string };
}

export interface ScriptResult<S> {
	state: S;
	wakeAt?: number | undefined;
}

/** Things that happen in the game that rules can react to. */
export type ScriptEvent =
	| { on: 'joined' | 'left' | 'buzzed'; player: UserId }
	| { on: 'answered'; player: UserId; value: DataValue }
	/** `player` is null when the host used the control. */
	| { on: 'control'; player: UserId | null; name: string; value: Value };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function minWake(a: number | undefined, b: number | undefined): number | undefined {
	if (a === undefined) return b;
	if (b === undefined) return a;
	return Math.min(a, b);
}

function withLog(script: ScriptState, entry: LogEntry): ScriptState {
	return { ...script, log: [...script.log, entry].slice(-MAX_LOG) };
}

function ruleName(script: ScriptState, id: string): string {
	return script.rules.find((r) => r.id === id)?.name ?? id;
}

export function log<S>(
	state: S,
	host: ScriptHost<S>,
	entry: Omit<LogEntry, 'rule'> & { rule: string },
): S {
	const script = host.script(state);
	return host.withScript(state, withLog(script, { ...entry, rule: ruleName(script, entry.rule) }));
}

function resolveBlock(rules: readonly Rule[], frame: Frame): readonly Action[] | null {
	const rule = rules.find((r) => r.id === frame.rule);
	if (!rule) return null;
	let block: readonly Action[] = rule.actions;
	for (let i = 0; i < frame.path.length; i += 2) {
		const action = block[frame.path[i] as number];
		const branch = frame.path[i + 1];
		if (!action) return null;
		if (action.do === 'if' && (branch === 'then' || branch === 'else')) block = action[branch];
		else if ((action.do === 'for-each' || action.do === 'while') && branch === 'body')
			block = action.body;
		else return null;
	}
	return block;
}

function envFor<S>(state: S, host: ScriptHost<S>, thread: Thread, ctx: ScriptContext): EvalEnv {
	return {
		world: host.world(state),
		eventPlayer: thread.eventPlayer,
		eventValue: thread.eventValue,
		items: thread.items,
		random: ctx.random,
		budget: { left: EVAL_BUDGET },
	};
}

/** Whether all of a rule's conditions hold, for an event player. */
export function conditionsHold(
	rule: Rule,
	world: World,
	eventPlayer: UserId | null,
	eventValue: Value,
	random: () => number,
): boolean {
	const env: EvalEnv = {
		world,
		eventPlayer,
		eventValue,
		items: {},
		random,
		budget: { left: EVAL_BUDGET },
	};
	return rule.conditions.every((c) => toBool(evaluate(c, env)));
}

// ---------------------------------------------------------------------------
// Running threads
// ---------------------------------------------------------------------------

/** Start a thread for a rule and run it until it finishes or waits. */
export function startRule<S>(
	state: S,
	host: ScriptHost<S>,
	rule: Rule,
	event: { player: UserId | null; value: Value },
	ctx: ScriptContext,
): ScriptResult<S> {
	const script = host.script(state);
	if (script.threads.length >= MAX_THREADS) {
		return {
			state: host.withScript(
				state,
				withLog(script, {
					at: ctx.now,
					rule: rule.name,
					level: 'error',
					message: `Not run: ${String(MAX_THREADS)} rules are already running`,
				}),
			),
		};
	}
	const thread: Thread = {
		id: script.nextThreadId,
		rule: rule.id,
		eventPlayer: event.player,
		eventValue: event.value,
		items: {},
		stack: [{ rule: rule.id, path: [], index: 0 }],
		wakeAt: null,
	};
	const started = host.withScript(state, {
		...script,
		nextThreadId: script.nextThreadId + 1,
		threads: [...script.threads, thread],
	});
	return runThread(started, host, thread.id, ctx);
}

/** Run one thread from where it is until it finishes, waits or is stopped. */
function runThread<S>(
	initial: S,
	host: ScriptHost<S>,
	threadId: number,
	ctx: ScriptContext,
): ScriptResult<S> {
	let state = initial;
	const found = host.script(state).threads.find((t) => t.id === threadId);
	if (!found) return { state };
	// Working copies; written back below.
	const stack: Frame[] = found.stack.map((f) => ({ ...f }));
	const items: Record<string, Value> = { ...found.items };
	let wakeAt: number | undefined;
	let steps = 0;
	let outcome: Outcome = { kind: 'done' };

	const thread = () => ({ ...found, items, stack });

	run: for (;;) {
		const frame = stack.at(-1);
		if (!frame) break;
		const block = resolveBlock(host.script(state).rules, frame);
		if (block === null) {
			outcome = { kind: 'stopped', why: 'Its rule changed while it was running' };
			break;
		}
		if (frame.index >= block.length) {
			const loop = frame.loop;
			if (loop?.kind === 'for' && loop.i + 1 < loop.items.length) {
				const i = loop.i + 1;
				frame.loop = { ...loop, i };
				items[loop.as] = loop.items[i] ?? null;
				frame.index = 0;
				continue;
			}
			if (loop?.kind === 'while') {
				if (++steps > MAX_STEPS) {
					outcome = {
						kind: 'stopped',
						why: `Stopped after ${String(MAX_STEPS)} steps without waiting (an endless loop?)`,
					};
					break;
				}
				if (toBool(evaluate(loop.cond, envFor(state, host, thread(), ctx)))) {
					frame.index = 0;
					continue;
				}
			}
			stack.pop();
			continue;
		}

		const at = frame.index;
		const action = block[at];
		frame.index += 1;
		if (!action) continue;
		if (++steps > MAX_STEPS) {
			outcome = {
				kind: 'stopped',
				why: `Stopped after ${String(MAX_STEPS)} steps without waiting (an endless loop?)`,
			};
			break;
		}
		const env = envFor(state, host, thread(), ctx);
		const into = (branch: Branch): Frame => ({
			rule: frame.rule,
			path: [...frame.path, at, branch],
			index: 0,
		});

		switch (action.do) {
			case 'wait': {
				const seconds = Math.max(0, toNumber(evaluate(action.seconds, env)));
				outcome = { kind: 'waiting', until: ctx.now + Math.round(seconds * 1000) };
				break run;
			}
			case 'if':
				stack.push(into(toBool(evaluate(action.cond, env)) ? 'then' : 'else'));
				break;
			case 'for-each': {
				const list = toList(evaluate(action.in, env));
				if (list.length === 0) break;
				items[action.as] = list[0] ?? null;
				stack.push({ ...into('body'), loop: { kind: 'for', as: action.as, items: list, i: 0 } });
				break;
			}
			case 'while':
				if (toBool(evaluate(action.cond, env))) {
					stack.push({ ...into('body'), loop: { kind: 'while', cond: action.cond } });
				}
				break;
			case 'abort':
				stack.length = 0;
				break;
			case 'call': {
				const target = host.script(state).rules.find((r) => r.id === action.rule);
				if (!target) {
					state = log(state, host, {
						at: ctx.now,
						rule: frame.rule,
						level: 'error',
						message: `There's no rule "${action.rule}" to run`,
					});
					break;
				}
				if (stack.length >= MAX_CALL_DEPTH) {
					outcome = { kind: 'stopped', why: 'Rules called each other too deeply' };
					break run;
				}
				stack.push({ rule: target.id, path: [], index: 0 });
				break;
			}
			case 'log':
				state = log(state, host, {
					at: ctx.now,
					rule: frame.rule,
					level: 'info',
					message: nameOf(evaluate(action.message, env), env.world).slice(0, 300),
				});
				break;
			case 'set':
			case 'add':
			case 'give-tag':
			case 'remove-tag':
			case 'move-to':
			case 'deal':
			case 'show':
			case 'publish':
			case 'clear-screens':
			case 'rearm-buzzers':
			case 'lock-answers': {
				const result = host.perform(state, action, env, ctx);
				state = result.state;
				wakeAt = minWake(wakeAt, result.wakeAt);
				if (result.error !== undefined) {
					state = log(state, host, {
						at: ctx.now,
						rule: frame.rule,
						level: 'error',
						message: result.error,
					});
				}
				break;
			}
			default:
				assertNever(action);
		}
	}

	// Write the thread back (or remove it).
	const script = host.script(state);
	const others = script.threads.filter((t) => t.id !== threadId);
	const done = outcome;
	switch (done.kind) {
		case 'waiting': {
			const next: Thread = { ...thread(), stack: stack.map((f) => ({ ...f })), wakeAt: done.until };
			state = host.withScript(state, { ...script, threads: [...others, next] });
			wakeAt = minWake(wakeAt, done.until);
			break;
		}
		case 'stopped':
			state = host.withScript(
				state,
				withLog(
					{ ...script, threads: others },
					{ at: ctx.now, rule: ruleName(script, found.rule), level: 'error', message: done.why },
				),
			);
			break;
		case 'done':
			state = host.withScript(state, { ...script, threads: others });
			break;
	}
	return wakeAt === undefined ? { state } : { state, wakeAt };
}

/** Resume threads whose wait is over. */
export function runDue<S>(initial: S, host: ScriptHost<S>, ctx: ScriptContext): ScriptResult<S> {
	let state = initial;
	let wakeAt: number | undefined;
	const due = host
		.script(state)
		.threads.filter((t) => t.wakeAt !== null && t.wakeAt <= ctx.now)
		.map((t) => t.id);
	for (const id of due) {
		const script = host.script(state);
		state = host.withScript(state, {
			...script,
			threads: script.threads.map((t) => (t.id === id ? { ...t, wakeAt: null } : t)),
		});
		const result = runThread(state, host, id, ctx);
		state = result.state;
		wakeAt = minWake(wakeAt, result.wakeAt);
	}
	return { state, wakeAt: minWake(wakeAt, nextWake(host.script(state))) };
}

/** When the next waiting thread wants to resume. */
export function nextWake(script: ScriptState): number | undefined {
	let next: number | undefined;
	for (const t of script.threads) if (t.wakeAt !== null) next = minWake(next, t.wakeAt);
	return next;
}

// ---------------------------------------------------------------------------
// Triggers
// ---------------------------------------------------------------------------

/** Run the rules listening for a game event whose conditions hold. */
export function fireEvent<S>(
	initial: S,
	host: ScriptHost<S>,
	event: ScriptEvent,
	ctx: ScriptContext,
): ScriptResult<S> {
	let state = initial;
	let wakeAt: number | undefined;
	const value = event.on === 'answered' || event.on === 'control' ? event.value : null;
	for (const rule of host.script(state).rules) {
		if (!rule.enabled || rule.event.on !== event.on) continue;
		if (rule.event.on === 'control' && event.on === 'control' && rule.event.name !== event.name)
			continue;
		if (!conditionsHold(rule, host.world(state), event.player, value, ctx.random)) continue;
		const result = startRule(state, host, rule, { player: event.player, value }, ctx);
		state = result.state;
		wakeAt = minWake(wakeAt, result.wakeAt);
	}
	return { state, wakeAt };
}

/** The host pressed a rule's button. */
export function pressButton<S>(
	state: S,
	host: ScriptHost<S>,
	ruleId: string,
	ctx: ScriptContext,
): ScriptResult<S> {
	const rule = host.script(state).rules.find((r) => r.id === ruleId);
	if (!rule || !rule.enabled || rule.event.on !== 'button') return { state };
	if (!conditionsHold(rule, host.world(state), null, null, ctx.random)) {
		return {
			state: log(state, host, {
				at: ctx.now,
				rule: rule.id,
				level: 'info',
				message: 'Not run: its conditions are false',
			}),
		};
	}
	return startRule(state, host, rule, { player: null, value: null }, ctx);
}

/**
 * Start ongoing rules whose conditions have just become true (per player for
 * "each player" rules). A rule already running for that player isn't
 * started again. Runs until nothing new triggers, within a bound.
 */
export function checkOngoing<S>(
	initial: S,
	host: ScriptHost<S>,
	ctx: ScriptContext,
): ScriptResult<S> {
	let state = initial;
	let wakeAt: number | undefined;
	for (let round = 0; round < MAX_ONGOING_ROUNDS; round++) {
		const script = host.script(state);
		const world = host.world(state);
		const ongoing: Record<string, boolean> = { ...script.ongoing };
		const toStart: { rule: Rule; player: UserId | null }[] = [];
		for (const rule of script.rules) {
			if (rule.event.on !== 'ongoing' && rule.event.on !== 'ongoing-each-player') continue;
			const players: (UserId | null)[] =
				rule.event.on === 'ongoing' ? [null] : world.roster.map((p) => p.userId);
			for (const player of players) {
				const key = player === null ? rule.id : `${rule.id}:${player}`;
				const now = rule.enabled && conditionsHold(rule, world, player, null, ctx.random);
				const was = ongoing[key] ?? false;
				ongoing[key] = now;
				const running = script.threads.some((t) => t.rule === rule.id && t.eventPlayer === player);
				if (now && !was && !running) toStart.push({ rule, player });
			}
		}
		state = host.withScript(state, { ...script, ongoing });
		if (toStart.length === 0) return { state, wakeAt };
		for (const { rule, player } of toStart) {
			const result = startRule(state, host, rule, { player, value: null }, ctx);
			state = result.state;
			wakeAt = minWake(wakeAt, result.wakeAt);
		}
	}
	return { state, wakeAt };
}

/**
 * Replace the rules. Threads in rules that changed or went (including calls
 * into them) are stopped, and changed ongoing rules re-arm.
 */
export function setRules(script: ScriptState, rules: readonly Rule[]): ScriptState {
	const changed = new Set<string>();
	for (const old of script.rules) {
		const now = rules.find((r) => r.id === old.id);
		if (!now || JSON.stringify(now) !== JSON.stringify(old)) changed.add(old.id);
	}
	const ongoing: Record<string, boolean> = {};
	for (const [key, value] of Object.entries(script.ongoing)) {
		const id = key.split(':')[0] ?? key;
		if (!changed.has(id)) ongoing[key] = value;
	}
	return {
		...script,
		rules,
		threads: script.threads.filter((t) => !t.stack.some((f) => changed.has(f.rule))),
		ongoing,
	};
}
