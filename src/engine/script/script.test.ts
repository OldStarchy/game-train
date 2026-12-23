import { describe, expect, it } from 'vitest';
import {
	gameViewFor,
	initialGameState,
	reduceGame,
	scoreOf,
	type GameAction,
	type GameState,
} from '../game';
import { RuleSchema, RulesSchema, type Action, type Expr, type Rule } from './index';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const C = 'cccccccc-0000-4000-8000-000000000003';
const D = 'dddddddd-0000-4000-8000-000000000004';
const roster = [
	{ userId: A, name: 'Alice' },
	{ userId: B, name: 'Bob' },
	{ userId: C, name: 'Cat' },
];

// --- Building rules ----------------------------------------------------------------------

const num = (value: number): Expr => ({ op: 'number', value });
const txt = (value: string): Expr => ({ op: 'text', value });
const me: Expr = { op: 'event-player' };
const game: Expr = { op: 'game' };
const item = (name: string): Expr => ({ op: 'item', name });
const tag = (name: string): Expr => ({ op: 'tag', name: txt(name) });
const get = (of: Expr, key: string): Expr => ({ op: 'get', of, key });
const cmp = (fn: '==' | '>=' | '<', a: Expr, b: Expr): Expr => ({ op: 'compare', fn, a, b });
const add = (of: Expr, key: string, amount: number): Action => ({
	do: 'add',
	of,
	key,
	amount: num(amount),
});
const say = (body: Expr, to: Expr | 'everyone' = 'everyone'): Action => ({
	do: 'show',
	widget: { kind: 'text', title: null, body },
	to: to === 'everyone' ? { kind: 'everyone' } : { kind: 'players', of: to },
	stage: false,
});

function rule(id: string, event: Rule['event'], actions: Action[], conditions: Expr[] = []): Rule {
	return { id, name: id, enabled: true, event, conditions, actions };
}

// --- Running -----------------------------------------------------------------------------

let clock = 0;
function run(state: GameState, ...actions: GameAction[]) {
	let s = state;
	let wakeAt: number | undefined;
	for (const action of actions) {
		const result = reduceGame(s, action, { now: clock, random: () => 0 });
		s = result.state;
		wakeAt = result.wakeAt;
	}
	return { state: s, wakeAt };
}

function withRules(...rules: Rule[]): GameState {
	clock = 0;
	return run(
		initialGameState(),
		{ type: 'roster', players: roster },
		{ type: 'set-rules', rules: RulesSchema.parse(rules) },
	).state;
}

const shown = (s: GameState, userId: string) => {
	const view = gameViewFor(userId, { game: s, players: s.roster });
	return view.screen === 'layout'
		? view.blocks.find((b) => b.kind === 'prompt')?.widget
		: undefined;
};
const errors = (s: GameState) =>
	s.script.log.filter((l) => l.level === 'error').map((l) => l.message);

// --- Tests -------------------------------------------------------------------------------

describe('host buttons', () => {
	const everyonePoint = rule('everyone-point', { on: 'button', label: 'Everyone +1' }, [
		{
			do: 'for-each',
			in: { op: 'players', selector: '' },
			as: 'p',
			body: [add(item('p'), 'score', 1)],
		},
	]);

	it('runs the rule when pressed', () => {
		const { state } = run(withRules(everyonePoint), { type: 'press', rule: 'everyone-point' });
		expect(roster.map((p) => scoreOf(state, { player: p.userId }))).toEqual([1, 1, 1]);
	});

	it('is undone as one step', () => {
		const pressed = run(withRules(everyonePoint), { type: 'press', rule: 'everyone-point' }).state;
		expect(pressed.undo.map((u) => u.label)).toEqual(['everyone-point']);
		const undone = run(pressed, { type: 'undo' }).state;
		expect(roster.map((p) => scoreOf(undone, { player: p.userId }))).toEqual([0, 0, 0]);
	});

	it("doesn't run a disabled rule, or one whose conditions are false", () => {
		const off = run(withRules({ ...everyonePoint, enabled: false }), {
			type: 'press',
			rule: 'everyone-point',
		}).state;
		expect(scoreOf(off, { player: A })).toBe(0);
		const blocked = run(
			withRules({ ...everyonePoint, conditions: [{ op: 'bool', value: false }] }),
			{
				type: 'press',
				rule: 'everyone-point',
			},
		).state;
		expect(scoreOf(blocked, { player: A })).toBe(0);
		expect(blocked.script.log.at(-1)?.message).toMatch(/conditions are false/);
	});
});

describe('player events', () => {
	it('reacts to the winner of a buzzer', () => {
		let s = withRules(
			rule('buzz-point', { on: 'buzzed' }, [
				add(me, 'score', 1),
				say({ op: 'join', of: [txt('Nice, '), { op: 'name', of: me }, txt('!')] }, me),
			]),
		);
		s = run(s, {
			type: 'manual',
			action: { type: 'push', widget: { kind: 'buzzer' }, targets: 'all' },
		}).state;
		clock = 100;
		const pressed = run(s, {
			type: 'manual',
			action: {
				type: 'input',
				from: B,
				promptId: 1,
				input: { kind: 'buzz', at: 100 },
				receivedAt: 100,
			},
		});
		expect(pressed.wakeAt).toBeDefined();
		clock = 1000;
		s = run(pressed.state, { type: 'tick' }).state;
		expect(scoreOf(s, { player: B })).toBe(1);
		expect(shown(s, B)).toEqual({ kind: 'text', body: 'Nice, Bob!' });
		// Alice still sees the buzzer: the message went only to Bob.
		expect(shown(s, A)?.kind).toBe('buzzer');
	});

	it('gets the answer as the event value', () => {
		let s = withRules(
			rule(
				'right-answer',
				{ on: 'answered' },
				[add(me, 'score', 2)],
				[cmp('==', { op: 'event-value' }, txt('Paris'))],
			),
		);
		s = run(s, {
			type: 'manual',
			action: {
				type: 'push',
				widget: { kind: 'choice', prompt: 'Capital of France?', options: ['Rome', 'Paris'] },
				targets: 'all',
			},
		}).state;
		const answer = (from: string, index: number) =>
			({
				type: 'manual',
				action: {
					type: 'input',
					from,
					promptId: 1,
					input: { kind: 'choice', index },
					receivedAt: 0,
				},
			}) as const;
		s = run(s, answer(A, 1), answer(B, 0)).state;
		expect(scoreOf(s, { player: A })).toBe(2);
		expect(scoreOf(s, { player: B })).toBe(0);
	});

	it('greets players who join, and only them', () => {
		let s = withRules(rule('hello', { on: 'joined' }, [add(me, 'joins', 1)]));
		s = run(s, { type: 'roster', players: [...roster, { userId: D, name: 'Dan' }] }).state;
		expect(s.data[`player:${D}`]).toEqual({ joins: 1 });
		expect(s.data[`player:${A}`]).toBeUndefined();
	});
});

describe('ongoing rules', () => {
	const teamTotal: Expr = {
		op: 'sum',
		of: { op: 'members', of: tag('team::red') },
		key: 'score',
	};

	it('fire when their conditions become true, not while they stay true', () => {
		let s = withRules(
			rule(
				'red-wins',
				{ on: 'ongoing' },
				[add(game, 'red-wins', 1)],
				[cmp('>=', teamTotal, num(3))],
			),
		);
		s = run(
			s,
			{ type: 'move-to', player: A, tag: 'team::red' },
			{ type: 'move-to', player: B, tag: 'team::red' },
			{ type: 'award', subjects: [{ player: A }], points: 2 },
		).state;
		expect(s.data.game).toBeUndefined();
		s = run(s, { type: 'award', subjects: [{ player: B }], points: 1 }).state;
		expect(s.data.game).toEqual({ 'red-wins': 1 });
		s = run(s, { type: 'award', subjects: [{ player: B }], points: 5 }).state;
		expect(s.data.game).toEqual({ 'red-wins': 1 });
		// False, then true again: fires again.
		s = run(
			s,
			{ type: 'award', subjects: [{ player: B }], points: -10 },
			{ type: 'award', subjects: [{ player: B }], points: 10 },
		).state;
		expect(s.data.game).toEqual({ 'red-wins': 2 });
	});

	it('track each player separately', () => {
		let s = withRules(
			rule(
				'leader',
				{ on: 'ongoing-each-player' },
				[{ do: 'give-tag', to: me, tag: txt('leader') }],
				[cmp('>=', get(me, 'score'), num(2))],
			),
		);
		s = run(s, { type: 'award', subjects: [{ player: C }], points: 2 }).state;
		expect(s.tags.players[C]).toEqual(['leader']);
		expect(s.tags.players[A]).toBeUndefined();
	});
});

describe('waits', () => {
	const flash = rule('flash', { on: 'button', label: 'Flash' }, [
		say(txt('Get ready')),
		{ do: 'wait', seconds: num(5) },
		{ do: 'clear-screens' },
		{ do: 'set', of: game, key: 'done', value: { op: 'bool', value: true } },
	]);

	it('suspend a rule as saved state and resume it on time', () => {
		const pressed = run(withRules(flash), { type: 'press', rule: 'flash' });
		expect(pressed.wakeAt).toBe(5000);
		expect(shown(pressed.state, A)).toEqual({ kind: 'text', body: 'Get ready' });
		// Survives a save and reload.
		const saved = JSON.parse(JSON.stringify(pressed.state)) as GameState;
		clock = 4999;
		const early = run(saved, { type: 'tick' }).state;
		expect(early.data.game).toBeUndefined();
		clock = 5000;
		const done = run(early, { type: 'tick' }).state;
		expect(done.data.game).toEqual({ done: true });
		expect(shown(done, A)).toBeUndefined();
		expect(done.script.threads).toEqual([]);
	});

	it('are stopped when their rule is edited', () => {
		const s = run(withRules(flash), { type: 'press', rule: 'flash' }).state;
		const edited = run(s, {
			type: 'set-rules',
			rules: [{ ...flash, name: 'Flash!' }],
		}).state;
		expect(edited.script.threads).toEqual([]);
		clock = 6000;
		expect(run(edited, { type: 'tick' }).state.data.game).toBeUndefined();
	});
});

describe('flow control', () => {
	it('loops, branches and calls other rules', () => {
		const s = run(
			withRules(
				rule('main', { on: 'button', label: 'Go' }, [
					{
						do: 'for-each',
						in: { op: 'players', selector: '' },
						as: 'p',
						body: [
							{
								do: 'if',
								cond: cmp('==', { op: 'name', of: item('p') }, txt('Bob')),
								then: [add(item('p'), 'score', 10)],
								else: [add(item('p'), 'score', 1)],
							},
						],
					},
					{ do: 'call', rule: 'bonus' },
				]),
				rule('bonus', { on: 'subroutine' }, [add(game, 'bonuses', 1)]),
			),
			{ type: 'press', rule: 'main' },
		).state;
		expect(roster.map((p) => scoreOf(s, { player: p.userId }))).toEqual([1, 10, 1]);
		expect(s.data.game).toEqual({ bonuses: 1 });
	});

	it('stops a runaway loop and logs it', () => {
		const s = run(
			withRules(
				rule('forever', { on: 'button', label: 'Oops' }, [
					{ do: 'while', cond: { op: 'bool', value: true }, body: [add(game, 'n', 1)] },
				]),
			),
			{ type: 'press', rule: 'forever' },
		).state;
		expect(s.script.threads).toEqual([]);
		expect(errors(s)[0]).toMatch(/endless loop/);
	});

	it('stops rules that call each other forever', () => {
		const s = run(
			withRules(
				rule('ping', { on: 'button', label: 'Ping' }, [{ do: 'call', rule: 'pong' }]),
				rule('pong', { on: 'subroutine' }, [{ do: 'call', rule: 'ping' }]),
			),
			{ type: 'press', rule: 'ping' },
		).state;
		expect(errors(s)[0]).toMatch(/too deeply/);
	});

	it('logs effects that make no sense, and carries on', () => {
		const s = run(
			withRules(
				rule('odd', { on: 'button', label: 'Odd' }, [
					{ do: 'give-tag', to: game, tag: txt('x') },
					add(game, 'after', 1),
				]),
			),
			{ type: 'press', rule: 'odd' },
		).state;
		expect(errors(s)).toEqual(['Only players and tags can have tags']);
		expect(s.data.game).toEqual({ after: 1 });
	});
});

describe('values', () => {
	it('stores players in game data and reads them back as players', () => {
		const s = run(
			withRules(
				rule('pick', { on: 'button', label: 'Pick' }, [
					{
						do: 'set',
						of: game,
						key: 'chosen',
						value: { op: 'top', of: { op: 'players', selector: '' }, key: 'score', lowest: false },
					},
					{
						do: 'set',
						of: game,
						key: 'chosen-name',
						value: { op: 'name', of: get(game, 'chosen') },
					},
				]),
			),
			{ type: 'award', subjects: [{ player: C }], points: 4 },
			{ type: 'press', rule: 'pick' },
		).state;
		expect(s.data.game).toEqual({ chosen: `player:${C}`, 'chosen-name': 'Cat' });
	});

	it('deals players into teams evenly', () => {
		let s = withRules(
			rule('deal', { on: 'button', label: 'Deal' }, [
				{ do: 'deal', players: { op: 'players', selector: '' }, into: 'team::*' },
			]),
		);
		s = run(
			s,
			{ type: 'make-teams', names: ['red', 'blue'] },
			{ type: 'press', rule: 'deal' },
		).state;
		const teamOf = (id: string) => s.tags.players[id]?.find((t) => t.startsWith('team::'));
		const teams = roster.map((p) => teamOf(p.userId));
		expect(teams.every((t) => t !== undefined)).toBe(true);
		expect(teams.filter((t) => t === 'team::red')).toHaveLength(2);
	});

	it('targets prompts by selector', () => {
		const s = run(
			withRules(
				rule('red-only', { on: 'button', label: 'Red' }, [
					{
						do: 'show',
						widget: { kind: 'buzzer', label: null },
						to: { kind: 'selector', selector: 'team::red' },
						stage: false,
					},
				]),
			),
			{ type: 'move-to', player: A, tag: 'team::red' },
			{ type: 'press', rule: 'red-only' },
		).state;
		expect(shown(s, A)?.kind).toBe('buzzer');
		expect(shown(s, B)).toBeUndefined();
	});
});

describe('rule schema', () => {
	const ok = rule('ok', { on: 'button', label: 'Ok' }, [add(game, 'n', 1)]);

	it('accepts a valid rule', () => {
		expect(RuleSchema.safeParse(ok).success).toBe(true);
	});

	it('refuses bad ids, keys and duplicate rules', () => {
		expect(RuleSchema.safeParse({ ...ok, id: 'Has Spaces' }).success).toBe(false);
		expect(RuleSchema.safeParse({ ...ok, actions: [add(game, 'Bad Key', 1)] }).success).toBe(false);
		expect(RulesSchema.safeParse([ok, ok]).success).toBe(false);
	});

	it('refuses rules nested too deeply to be safe', () => {
		let deep: Expr = num(1);
		for (let i = 0; i < 40; i++) deep = { op: 'not', of: deep };
		expect(RuleSchema.safeParse({ ...ok, conditions: [deep] }).success).toBe(false);
	});
});
