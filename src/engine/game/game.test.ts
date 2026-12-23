import { describe, expect, it } from 'vitest';
import type { ManualAction } from '../segments/manual';
import {
	gameViewFor,
	infoBlockFor,
	TEAM_SCORES_CARD,
	type InfoWidget,
	initialGameState,
	migrateSavedGame,
	parseSelector,
	reduceGame,
	runQuery,
	scoreOf,
	selectorError,
	effectiveTags,
	HOST_VIEWER,
	type GameAction,
	type GameState,
	type Query,
	type QueryContext,
	tagSources,
} from './index';
import { setTagTag, type TagGraph } from './tags';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const C = 'cccccccc-0000-4000-8000-000000000003';
const players = [
	{ userId: A, name: 'Alice' },
	{ userId: B, name: 'Bob' },
	{ userId: C, name: 'Cara' },
];

function run(state: GameState, ...actions: GameAction[]): GameState {
	for (const action of actions)
		state = reduceGame(state, action, { now: 0, random: () => 0 }).state;
	return state;
}

const manual = (action: ManualAction): GameAction => ({ type: 'manual', action });
const ctx = (game: GameState): QueryContext => ({ game, players });
const asPlayer = (id: string) => ({ kind: 'player', id }) as const;

/** Red: Alice and Cara; Blue: Bob. */
function teams(): GameState {
	return run(
		initialGameState(),
		{ type: 'make-teams', names: ['red', 'blue'] },
		{ type: 'move-to', player: A, tag: 'team::red' },
		{ type: 'move-to', player: B, tag: 'team::blue' },
		{ type: 'move-to', player: C, tag: 'team::red' },
	);
}

describe('tags', () => {
	it('a tag on a tag applies to its holders, transitively', () => {
		const s = run(
			teams(),
			{ type: 'tag', on: { tag: 'team::red' }, tag: 'attacking', add: true },
			{ type: 'tag', on: { tag: 'attacking' }, tag: 'armed', add: true },
		);
		expect([...effectiveTags(s.tags, A)].sort()).toEqual(['armed', 'attacking', 'team::red']);
		expect([...effectiveTags(s.tags, B)]).toEqual(['team::blue']);
	});

	it('refuses to make a tag imply itself', () => {
		let g: TagGraph | null = { players: {}, tags: {} };
		g = setTagTag(g, 'a', 'b', true);
		g = g && setTagTag(g, 'b', 'c', true);
		expect(g && setTagTag(g, 'c', 'a', true)).toBeNull();
		expect(g && setTagTag(g, 'a', 'a', true)).toBeNull();
	});

	it('move-to switches within a scope and keeps other tags', () => {
		const s = run(
			teams(),
			{ type: 'tag', on: { player: A }, tag: 'captain', add: true },
			{ type: 'move-to', player: A, tag: 'team::blue' },
		);
		expect(s.tags.players[A]).toEqual(['captain', 'team::blue']);
	});

	it('moving teams never moves data', () => {
		const s = run(
			teams(),
			{ type: 'award', subjects: [{ player: A }], points: 3 },
			{ type: 'award', subjects: [{ tag: 'team::red' }], points: 5 },
			{ type: 'move-to', player: A, tag: 'team::blue' },
		);
		expect(scoreOf(s, { player: A })).toBe(3);
		expect(scoreOf(s, { tag: 'team::red' })).toBe(5);
		expect(scoreOf(s, { tag: 'team::blue' })).toBe(0);
	});

	it('explains where each effective tag comes from', () => {
		let s = teams();
		s = run(s, { type: 'tag', on: { tag: 'team::red' }, tag: 'attacking', add: true });
		s = run(s, { type: 'tag', on: { tag: 'attacking' }, tag: 'armed', add: true });
		s = run(s, { type: 'tag', on: { player: A }, tag: 'captain', add: true });
		expect(Object.fromEntries(tagSources(s.tags, A))).toEqual({
			'team::red': null,
			captain: null,
			attacking: 'team::red',
			armed: 'attacking',
		});
	});

	it('creates a tag with its visibility as one undoable step', () => {
		const before = initialGameState();
		const s = run(before, {
			type: 'create-tag',
			name: 'traitor',
			definition: { visibility: 'self' },
		});
		expect(s.tagNames).toContain('traitor');
		expect(s.tagDefs.traitor).toEqual({ visibility: 'self' });
		const undone = run(s, { type: 'undo' });
		expect(undone.tagNames).toEqual(before.tagNames);
		expect(undone.tagDefs).toEqual(before.tagDefs);
	});
});

describe('selectors', () => {
	it('parses with ! tighter than & tighter than |', () => {
		expect(parseSelector('a | b & !c')).toEqual({
			op: 'or',
			args: [
				{ op: 'tag', pattern: 'a' },
				{
					op: 'and',
					args: [
						{ op: 'tag', pattern: 'b' },
						{ op: 'not', arg: { op: 'tag', pattern: 'c' } },
					],
				},
			],
		});
	});

	it.each([
		['', 'empty'],
		['team::', "isn't a tag"],
		['a &', 'incomplete'],
		['(a', 'Missing'],
		['a b', 'Unexpected'],
		['@nobody', "isn't a player"],
		['Team', 'Unexpected'],
	])('rejects %j', (source, message) => {
		expect(selectorError(source)).toContain(message);
	});

	it('targets prompts by selector, and ignores input from players outside it', () => {
		const s = run(
			teams(),
			manual({
				type: 'push',
				widget: { kind: 'buzzer' },
				targets: { selector: 'team::red & !captain' },
			}),
		);
		const view = (id: string) => gameViewFor(id, ctx(s));
		expect(view(A)).toMatchObject({
			blocks: expect.arrayContaining([expect.objectContaining({ kind: 'prompt' })]) as unknown,
		});
		expect(JSON.stringify(view(B))).not.toContain('"prompt"');

		const after = reduceGame(
			s,
			manual({
				type: 'input',
				from: B,
				promptId: 1,
				input: { kind: 'buzz', at: 1 },
				receivedAt: 1,
			}),
			{ now: 1, random: () => 0 },
		).state;
		expect(after.manual.prompts.at(-1)?.buzz.presses).toEqual([]);
	});
});

describe('queries, as each viewer sees them', () => {
	const q = (query: Partial<Query> & Pick<Query, 'from' | 'select'>) => query;

	it('shows a player their own team on the team card', () => {
		const view = gameViewFor(A, ctx(teams()));
		expect(view).toEqual({
			screen: 'layout',
			blocks: [
				{
					kind: 'info',
					id: 'your-team',
					template: "You're on team {value}",
					columns: ['value'],
					rows: [['red']],
					offset: 0,
					total: 1,
				},
				{
					kind: 'info',
					id: 'team-scores',
					title: 'Teams',
					columns: ['value', 'score'],
					headings: ['Team', 'Points'],
					rows: [
						['red', 0],
						['blue', 0],
					],
					offset: 0,
					total: 2,
					ranked: true,
					ranks: [1, 1],
					own: { index: 0, rank: 1, cells: ['red', 0] },
				},
			],
		});
	});

	it('shows every player the team scores, highest first', () => {
		const s = run(teams(), { type: 'award', subjects: [{ tag: 'team::blue' }], points: 2 });
		const view = gameViewFor(A, ctx(s));
		const scores =
			view.screen === 'layout'
				? view.blocks.find((b) => b.kind === 'info' && b.id === 'team-scores')
				: null;
		expect(scores).toMatchObject({
			rows: [
				['blue', 2],
				['red', 0],
			],
		});
	});

	describe('long results', () => {
		const many = Array.from({ length: 23 }, (_, i) => ({
			userId: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
			name: `P${String(i)}`,
		}));
		const board: InfoWidget = {
			id: 'board',
			title: 'Scores',
			query: {
				from: 'players',
				select: ['name', 'score'],
				defaults: { score: 0 },
				orderBy: [{ key: 'score', dir: 'desc' }],
			},
			preview: 3,
			pageSize: 10,
		};
		// Player i has score i, so the order is P22, P21, … P0.
		const scored = many.reduce(
			(s, p, i) => run(s, { type: 'award', subjects: [{ player: p.userId }], points: i }),
			initialGameState(),
		);
		const qctx: QueryContext = { game: scored, players: many };
		const me = many[2]?.userId ?? '';

		it("shows a preview, and the viewer's own row wherever it falls", () => {
			const block = infoBlockFor(board, asPlayer(me), qctx);
			expect(block).toMatchObject({
				rows: [
					['P22', 22],
					['P21', 21],
					['P20', 20],
				],
				offset: 0,
				total: 23,
				ranked: true,
				ranks: [1, 2, 3],
				own: { index: 20, rank: 21, cells: ['P2', 2] },
			});
			expect(block).not.toHaveProperty('pageSize');
		});

		it('sends the page asked for, clamped to the last', () => {
			expect(infoBlockFor(board, asPlayer(me), qctx, 1)).toMatchObject({
				offset: 10,
				pageSize: 10,
				total: 23,
			});
			const last = infoBlockFor(board, asPlayer(me), qctx, 99);
			expect(last).toMatchObject({ offset: 20, pageSize: 10 });
			expect(last?.rows).toHaveLength(3);
		});

		it('pages per device', () => {
			const game = { ...scored, layout: [board] };
			const view = gameViewFor(me, { game, players: many }, new Map([['board', 2]]));
			const other = gameViewFor(many[0]?.userId ?? '', { game, players: many });
			expect(view.screen === 'layout' && view.blocks[0]).toMatchObject({ offset: 20 });
			expect(other.screen === 'layout' && other.blocks[0]).toMatchObject({ offset: 0 });
		});

		it('marks the team a viewer is on as theirs', () => {
			const block = infoBlockFor(TEAM_SCORES_CARD, asPlayer(B), ctx(teams()));
			expect(block?.own).toEqual({ index: 1, rank: 1, cells: ['blue', 0] });
		});
	});

	it('keeps a holder-only tag secret from everyone else', () => {
		const s = run(
			teams(),
			{ type: 'define-tag', pattern: 'traitor', definition: { visibility: 'self' } },
			{ type: 'tag', on: { player: B }, tag: 'traitor', add: true },
		);
		const traitors = q({ from: 'players', with: 'traitor', select: ['name'] });
		expect(runQuery(traitors, asPlayer(A), ctx(s))).toEqual([]);
		expect(runQuery(traitors, asPlayer(B), ctx(s))).toEqual([{ name: 'Bob' }]);
		expect(runQuery(traitors, HOST_VIEWER, ctx(s))).toEqual([{ name: 'Bob' }]);
		// Bob's card says so; Alice's view never mentions it.
		expect(JSON.stringify(gameViewFor(B, ctx(s)))).toContain('traitor');
		expect(JSON.stringify(gameViewFor(A, ctx(s)))).not.toContain('traitor');
	});

	it('lets holders of a holders-only tag see each other', () => {
		const s = run(
			teams(),
			{ type: 'define-tag', pattern: 'traitor', definition: { visibility: 'holders' } },
			{ type: 'tag', on: { player: A }, tag: 'traitor', add: true },
			{ type: 'tag', on: { player: B }, tag: 'traitor', add: true },
		);
		const traitors = q({ from: 'players', with: 'traitor', select: ['name'] });
		expect(runQuery(traitors, asPlayer(A), ctx(s))).toEqual([{ name: 'Alice' }, { name: 'Bob' }]);
		expect(runQuery(traitors, asPlayer(C), ctx(s))).toEqual([]);
	});

	it('treats undefined tags as host-only', () => {
		const s = run(teams(), { type: 'tag', on: { player: A }, tag: 'marked', add: true });
		expect(runQuery(q({ from: 'viewer-tags', select: ['name'] }), asPlayer(A), ctx(s))).toEqual([
			{ name: 'team::red' },
		]);
	});

	it('`matching` filters tags by name; `with` filters by the tags they carry', () => {
		const s = run(
			teams(),
			{ type: 'define-tag', pattern: 'attacking', definition: { visibility: 'everyone' } },
			{ type: 'tag', on: { tag: 'team::red' }, tag: 'attacking', add: true },
			{ type: 'award', subjects: [{ tag: 'team::red' }], points: 2 },
			{ type: 'award', subjects: [{ tag: 'team::blue' }], points: 7 },
		);
		const allTeams = q({
			from: 'tags',
			matching: 'team::*',
			select: ['value', 'score'],
			orderBy: [{ key: 'score', dir: 'desc' }],
		});
		expect(runQuery(allTeams, asPlayer(A), ctx(s))).toEqual([
			{ value: 'blue', score: 7 },
			{ value: 'red', score: 2 },
		]);
		const attackingTeams = q({
			from: 'tags',
			matching: 'team::*',
			with: 'attacking',
			select: ['value'],
		});
		expect(runQuery(attackingTeams, asPlayer(B), ctx(s))).toEqual([{ value: 'red' }]);
		// And the team's tag applies to its members.
		const attackers = q({ from: 'players', with: 'attacking', select: ['name'] });
		expect(runQuery(attackers, asPlayer(B), ctx(s))).toEqual([{ name: 'Alice' }, { name: 'Cara' }]);
	});

	it('leaves private data keys out for players but not the host', () => {
		const s = {
			...run(teams(), { type: 'set-data', subject: { player: A }, key: 'target', value: 'Bob' }),
			privateKeys: ['target'],
		};
		const query = q({ from: 'players', with: '@' + A, select: ['name', 'target'] });
		expect(runQuery(query, asPlayer(A), ctx(s))).toEqual([{ name: 'Alice', target: null }]);
		expect(runQuery(query, HOST_VIEWER, ctx(s))).toEqual([{ name: 'Alice', target: 'Bob' }]);
	});
});

describe('game data', () => {
	it('deletes keys, dropping subjects left empty', () => {
		const s = run(
			initialGameState(),
			{ type: 'set-data', subject: 'game', key: 'round', value: 2 },
			{ type: 'award', subjects: [{ player: A }], points: 1 },
			{ type: 'delete-data', subject: { player: A }, key: 'score' },
		);
		expect(s.data).toEqual({ game: { round: 2 } });
		expect(run(s, { type: 'undo' }).data[`player:${A}`]).toEqual({ score: 1 });
	});

	it('shows players and tags stored by rules by name', () => {
		const s = run(
			teams(),
			{ type: 'set-data', subject: { player: A }, key: 'partner', value: `player:${B}` },
			{ type: 'set-data', subject: { player: A }, key: 'rival', value: 'tag:team::blue' },
		);
		const q: Query = { from: 'players', with: `@${A}`, select: ['partner', 'rival'] };
		expect(runQuery(q, asPlayer(A), ctx(s))).toEqual([{ partner: 'Bob', rival: 'blue' }]);
	});

	it('hides private keys from players, undoably', () => {
		const s = run(
			teams(),
			{ type: 'set-data', subject: { player: A }, key: 'target', value: 'Bob' },
			{ type: 'set-private', key: 'target', private: true },
		);
		const q: Query = { from: 'players', select: ['name', 'target'] };
		expect(runQuery(q, asPlayer(A), ctx(s))[0]).toEqual({ name: 'Alice', target: null });
		expect(runQuery(q, HOST_VIEWER, ctx(s))[0]).toEqual({ name: 'Alice', target: 'Bob' });
		expect(run(s, { type: 'undo' }).privateKeys).toEqual([]);
	});
});

describe('undo', () => {
	it('reverts host actions of every kind, in order', () => {
		const s = run(
			teams(),
			{ type: 'award', subjects: [{ player: A }], points: 2 },
			{ type: 'move-to', player: A, tag: 'team::blue' },
			manual({ type: 'push', widget: { kind: 'text', body: 'hi' }, targets: 'all' }),
		);
		expect(s.undo.slice(-3).map((u) => u.label)).toEqual(['+2', 'move to team::blue', 'show text']);
		const one = run(s, { type: 'undo' });
		expect(one.manual.prompts).toEqual([]);
		const two = run(one, { type: 'undo' });
		expect(two.tags.players[A]).toEqual(['team::red']);
		const three = run(two, { type: 'undo' });
		expect(scoreOf(three, { player: A })).toBe(0);
	});

	it("keeps players' answers when a later score change is undone", () => {
		const s = run(
			initialGameState(),
			manual({
				type: 'push',
				widget: { kind: 'text-input', prompt: '?', maxLength: 140 },
				targets: 'all',
			}),
			{ type: 'award', subjects: [{ player: A }], points: 1 },
			manual({
				type: 'input',
				from: B,
				promptId: 1,
				input: { kind: 'text', value: 'late' },
				receivedAt: 2,
			}),
			{ type: 'undo' },
		);
		expect(scoreOf(s, { player: A })).toBe(0);
		expect(s.manual.prompts.at(-1)?.responses[B]).toEqual({ kind: 'text', value: 'late' });
	});

	it('awards several players in one step, undone together', () => {
		const s = run(initialGameState(), {
			type: 'award',
			subjects: [{ player: A }, { player: B }],
			points: 1,
			label: '+1 Alice, Bob',
		});
		expect([scoreOf(s, { player: A }), scoreOf(s, { player: B })]).toEqual([1, 1]);
		expect(s.undo.map((e) => e.label)).toEqual(['+1 Alice, Bob']);
		const undone = run(s, { type: 'undo' });
		expect([scoreOf(undone, { player: A }), scoreOf(undone, { player: B })]).toEqual([0, 0]);
	});

	it('undoing a prompt for some players keeps answers others gave since', () => {
		const ask = manual({
			type: 'push',
			widget: { kind: 'text-input', prompt: '?', maxLength: 140 },
			targets: [A, B],
		});
		const answer = (from: string, value: string, promptId: number) =>
			manual({ type: 'input', from, promptId, input: { kind: 'text', value }, receivedAt: 1 });
		const s = run(
			initialGameState(),
			ask,
			answer(A, 'first', 1),
			manual({ type: 'push', widget: { kind: 'text', body: 'shh' }, targets: [B] }),
			answer(A, 'second', 1),
			{ type: 'undo' },
		);
		expect(s.manual.prompts.map((p) => p.id)).toEqual([1]);
		expect(s.manual.prompts[0]?.responses[A]).toEqual({ kind: 'text', value: 'second' });
	});

	it('undoing a publish brings back what was showing and the staged scene', () => {
		const s = run(
			initialGameState(),
			manual({ type: 'push', widget: { kind: 'buzzer' }, targets: 'all' }),
			manual({ type: 'stage', widget: { kind: 'text', body: 'hi' }, targets: [A] }),
			manual({ type: 'publish' }),
		);
		expect(s.manual.prompts.map((p) => p.widget.kind)).toEqual(['text']);
		const undone = run(s, { type: 'undo' });
		expect(undone.manual.prompts.map((p) => p.widget.kind)).toEqual(['buzzer']);
		expect(undone.manual.staged).toHaveLength(1);
	});

	it('does not record player input or no-op actions', () => {
		const s = run(initialGameState(), manual({ type: 'clear' }), {
			type: 'award',
			subjects: [{ player: A }],
			points: 0,
		});
		expect(s.undo).toEqual([]);
	});
});

describe('saved games', () => {
	it('converts a v2 save: the single prompt becomes the live list', () => {
		const v2 = initialGameState();
		const prompt = {
			id: 3,
			widget: { kind: 'buzzer' },
			targets: 'all',
			openedAt: 0,
			locked: false,
			responses: {},
			buzz: { presses: [], judgeAt: null, winner: null, excluded: [] },
		};
		const migrated = migrateSavedGame({
			v: 2,
			state: {
				...v2,
				manual: { settings: v2.manual.settings, nextPromptId: 4, prompt },
				undo: [{ label: 'show buzzer', restore: 'prompt', prompt: null }],
			},
		});
		expect(migrated?.manual.prompts).toEqual([prompt]);
		expect(migrated?.manual.staged).toEqual([]);
		expect(migrated?.undo).toEqual([]);
	});

	it('converts a v1 (manual-only) save: scores become game data', () => {
		const migrated = migrateSavedGame({
			v: 1,
			state: {
				settings: { buzzWindowMs: 300, trustTimestamps: true },
				nextPromptId: 4,
				prompt: null,
				scores: { [A]: 3 },
				undo: [{ label: '+1', restore: 'scores', scores: {} }],
			},
		});
		expect(migrated?.manual.nextPromptId).toBe(4);
		expect(migrated && scoreOf(migrated, { player: A })).toBe(3);
		expect(migrated?.undo).toEqual([]);
	});

	it('rejects unknown saves', () => {
		expect(migrateSavedGame({ v: 99, state: {} })).toBeNull();
		expect(migrateSavedGame({})).toBeNull();
	});
});
