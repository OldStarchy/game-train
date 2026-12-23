import { describe, expect, it } from 'vitest';
import { initialGameState, reduceGame, scoreOf, type GameAction, type GameState } from '../game';
import { EXAMPLES, RulesSchema } from '../script';
import {
	applyProgramme,
	blankProgramme,
	parseProgramme,
	programmeFromState,
	ProgrammeSchema,
	stateFromProgramme,
} from './index';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';

function run(state: GameState, ...actions: GameAction[]): GameState {
	return actions.reduce((s, a) => reduceGame(s, a, { now: 0, random: () => 0 }).state, state);
}

const buzzPoint = EXAMPLES.find((e) => e.title === 'Point for the buzz winner');

/** A game set up in advance, then played a little. */
function prepared(): GameState {
	if (!buzzPoint) throw new Error('example missing');
	return run(
		initialGameState(),
		{ type: 'make-teams', names: ['red', 'blue'] },
		{ type: 'create-tag', name: 'attacking', definition: { visibility: 'everyone' } },
		{ type: 'tag', on: { tag: 'team::red' }, tag: 'attacking', add: true },
		{ type: 'set-data', subject: 'game', key: 'answer', value: 'Paris' },
		{ type: 'set-data', subject: { tag: 'team::blue' }, key: 'lives', value: 3 },
		{ type: 'set-private', key: 'answer', private: true },
		{ type: 'set-rules', rules: RulesSchema.parse([{ id: 'buzz-point', ...buzzPoint.rule }]) },
		// Things about the players in this game, which a programme leaves out:
		{ type: 'roster', players: [{ userId: A, name: 'Alice' }] },
		{ type: 'move-to', player: A, tag: 'team::red' },
		{ type: 'award', subjects: [{ player: A }], points: 5 },
	);
}

describe('programmes', () => {
	it('capture the setup of a game, not its players', () => {
		const programme = programmeFromState(prepared(), { name: 'Quiz night', description: 'Fun' });
		expect(ProgrammeSchema.safeParse(JSON.parse(JSON.stringify(programme))).success).toBe(true);
		expect(programme).toMatchObject({
			name: 'Quiz night',
			tags: {
				names: ['team::red', 'team::blue', 'attacking'],
				onTags: { 'team::red': ['attacking'] },
			},
			data: { game: { answer: 'Paris' }, tags: { 'team::blue': { lives: 3 } } },
			privateKeys: ['answer'],
			rules: [expect.objectContaining({ id: 'buzz-point' })],
		});
		expect(JSON.stringify(programme)).not.toContain(A);
	});

	it('start a game set up as they describe, ready to play', () => {
		const programme = programmeFromState(prepared(), { name: 'Quiz night', description: '' });
		let s = stateFromProgramme(programme);
		expect(s.tags.tags['team::red']).toEqual(['attacking']);
		expect(s.data['tag:team::blue']).toEqual({ lives: 3 });
		// Its rules run: the buzz winner gets a point.
		s = run(
			s,
			{ type: 'roster', players: [{ userId: B, name: 'Bob' }] },
			{ type: 'manual', action: { type: 'push', widget: { kind: 'buzzer' }, targets: 'all' } },
			{
				type: 'manual',
				action: {
					type: 'input',
					from: B,
					promptId: 1,
					input: { kind: 'buzz', at: 0 },
					receivedAt: 0,
				},
			},
		);
		s = reduceGame(s, { type: 'tick' }, { now: 1000, random: () => 0 }).state;
		expect(scoreOf(s, { player: B })).toBe(1);
	});

	it('load into a running game, keeping the players', () => {
		const live = prepared();
		const loaded = applyProgramme(live, blankProgramme('Fresh'));
		expect(loaded.roster).toEqual(live.roster);
		expect(scoreOf(loaded, { player: A })).toBe(5);
		expect(loaded.tags.players[A]).toEqual(['team::red']);
		expect(loaded.script.rules).toEqual([]);
		expect(loaded.data.game).toBeUndefined();
		expect(loaded.undo).toEqual([]);
	});

	it('are loaded through the game, like any host action', () => {
		const programme = programmeFromState(prepared(), { name: 'Quiz night', description: '' });
		const s = run(initialGameState(), { type: 'load-programme', programme });
		expect(s.script.rules.map((r) => r.id)).toEqual(['buzz-point']);
	});
});

describe('reading a saved programme', () => {
	it('accepts the current version', () => {
		const result = parseProgramme(blankProgramme('New'));
		expect(result.ok).toBe(true);
	});

	it('refuses programmes from a newer app, and anything invalid', () => {
		const newer = parseProgramme({ ...blankProgramme('New'), schemaVersion: 99 });
		expect(newer.ok || newer.error).toMatch(/newer version/);
		expect(parseProgramme({ hello: 1 })).toEqual({ ok: false, error: "That isn't a programme." });
		const bad = {
			...blankProgramme('New'),
			tags: { names: ['Not A Tag'], definitions: {}, onTags: {} },
		};
		const invalid = parseProgramme(bad);
		expect(invalid.ok || invalid.error).toMatch(/tags\.names\.0/);
	});
});
