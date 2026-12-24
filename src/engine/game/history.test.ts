import { describe, expect, it } from 'vitest';
import type { Drawing } from '../../protocol/drawing';
import { ViewSchema } from '../../protocol/messages';
import {
	gameViewFor,
	initialGameState,
	picturesIn,
	reduceGame,
	screenViewFor,
	type GameAction,
	type GameState,
} from '.';

const AVA = '00000000-0000-4000-8000-000000000001';
const BEN = '00000000-0000-4000-8000-000000000002';
const players = [
	{ userId: AVA, name: 'Ava' },
	{ userId: BEN, name: 'Ben' },
];
const drawing: Drawing = { strokes: [{ tool: 'brush', ink: 3, points: 'AAA' }] };

function play(...actions: GameAction[]): GameState {
	return actions.reduce(
		(s, a, i) => reduceGame(s, a, { now: i * 1000, random: () => 0 }).state,
		reduceGame(initialGameState(), { type: 'roster', players }, { now: 0, random: () => 0 }).state,
	);
}
const more = (state: GameState, ...actions: GameAction[]) =>
	actions.reduce((s, a) => reduceGame(s, a, { now: 1e6, random: () => 0 }).state, state);
const lines = (state: GameState) =>
	state.history.entries.map((e) => `${e.secret ? '(secret) ' : ''}${e.text}`);

const show = (widget: object, targets: 'all' | string[] = 'all') =>
	({ type: 'manual', action: { type: 'push', widget, targets } }) as GameAction;
const input = (from: string, promptId: number, value: object) =>
	({
		type: 'manual',
		action: { type: 'input', from, promptId, input: value, receivedAt: 0 },
	}) as GameAction;
const award = (points: number, ...ids: string[]): GameAction => ({
	type: 'award',
	subjects: ids.map((player) => ({ player })),
	points,
	label: 'points',
});

describe('the history', () => {
	it('tells what happened, in words', () => {
		const state = play(
			show({ kind: 'text-input', prompt: 'Capital of Fiji?', maxLength: 80 }),
			input(AVA, 1, { kind: 'text', value: 'Nadi' }),
			input(AVA, 1, { kind: 'text', value: 'Suva' }),
			input(BEN, 1, { kind: 'text', value: 'Apia' }),
			award(5, AVA),
			award(1, AVA, BEN),
		);
		expect(lines(state)).toEqual([
			'Asked everyone: Capital of Fiji?',
			'Ava answered “Suva”',
			'Ben answered “Apia”',
			'Ava +5',
			'Ava, Ben +1',
		]);
	});

	it('marks what only some people knew', () => {
		const state = play(
			{ type: 'create-tag', name: 'traitor', definition: { visibility: 'self' } },
			{ type: 'tag', on: { player: AVA }, tag: 'traitor', add: true },
			show({ kind: 'text', body: 'You are the traitor' }, [AVA]),
		);
		expect(lines(state)).toEqual([
			'(secret) Ava is traitor',
			'(secret) Told Ava: You are the traitor',
		]);
	});

	it('takes back what the host undoes, but not what players did', () => {
		const asked = play(show({ kind: 'choice', prompt: 'Tea?', options: ['Yes', 'No'] }));
		const answered = more(asked, award(3, BEN), input(AVA, 1, { kind: 'choice', index: 0 }));
		expect(lines(more(answered, { type: 'undo' }))).toEqual([
			'Asked everyone: Tea?',
			'Ava picked “Yes”',
		]);
	});

	it('only records what the programme asks for', () => {
		const state = more(
			play({ type: 'edit-programme', change: { recording: ['answers'] } }),
			show({ kind: 'text-input', prompt: 'Name?', maxLength: 80 }),
			input(AVA, 1, { kind: 'text', value: 'Ava' }),
			award(1, AVA),
		);
		expect(lines(state)).toEqual(['Ava answered “Ava”']);
	});
});

describe('the recap', () => {
	const ended = play(
		show({ kind: 'text', body: 'You are the imposter' }, [AVA]),
		show({ kind: 'text', body: 'Embarrassing' }, [BEN]),
	);
	const views = (state: GameState) => {
		const ctx = { game: state, players: players.map((p) => ({ ...p, avatar: null })) };
		return [gameViewFor(BEN, ctx), screenViewFor(ctx)];
	};

	it('reaches nobody until the host shows it, and never what is left out', () => {
		expect(JSON.stringify(views(ended))).not.toContain('imposter');
		const [, second] = ended.history.entries;
		const shown = more(
			ended,
			{ type: 'omit', entry: second?.id ?? 0, omit: true },
			{ type: 'recap', show: true },
		);
		for (const view of views(shown)) {
			expect(ViewSchema.safeParse(view).error).toBeUndefined();
			expect(JSON.stringify(view)).toContain('Told Ava: You are the imposter');
			expect(JSON.stringify(view)).not.toContain('Embarrassing');
		}
		expect(JSON.stringify(views(more(shown, { type: 'recap', show: false })))).not.toContain(
			'imposter',
		);
	});
});

describe('drawings', () => {
	const asked = play(show({ kind: 'drawing', prompt: 'A cat' }, [AVA]));

	it('are kept once and referred to by id', () => {
		const state = more(asked, input(AVA, 1, { kind: 'drawing', drawing }));
		expect(state.pictures).toEqual({ 'pic-1': drawing });
		expect(state.manual.prompts[0]?.responses[AVA]).toEqual({ kind: 'picture', picture: 'pic-1' });
		expect(state.history.entries.at(-1)).toMatchObject({
			text: 'Ava drew “A cat”',
			picture: 'pic-1',
		});
		const ctx = { game: state, players: [] };
		expect(picturesIn(gameViewFor(AVA, ctx))).toEqual(['pic-1']);
		// Ben isn't shown it, so his phone isn't sent it.
		expect(picturesIn(gameViewFor(BEN, ctx))).toEqual([]);
	});

	it("aren't kept from someone who wasn't asked", () => {
		expect(more(asked, input(BEN, 1, { kind: 'drawing', drawing }))).toBe(asked);
	});

	it('make way for others once nothing shows them', () => {
		let state = asked;
		for (let i = 0; i < 80; i++) state = more(state, input(AVA, 1, { kind: 'drawing', drawing }));
		expect(Object.keys(state.pictures).length).toBeLessThanOrEqual(61);
		expect(state.pictures['pic-80']).toBeDefined();
	});
});
