import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { reduceGame, scoreOf, type GameState } from '../engine/game';
import { BUILT_IN, stateFromProgramme, type Programme } from '../engine/programme';
import { warningsIn } from './check';
import { runTurn, startTurn, type TurnOptions, type TurnStart } from './chat';
import { listChanges, mergeChanges, outline } from './draft';
import { describeGame, toHostFixes } from './live';
import { AiError, type AiProvider } from './provider';
import { systemPrompt } from './reference';
import { rehearse } from './rehearse';
import { activityFor, toolsFor, Workspace } from './tools';

function builtIn(id: string): Programme {
	const found = BUILT_IN.find((b) => b.id === id);
	if (!found) throw new Error(id);
	return found.programme;
}
const quiz = builtIn('quiz-night');
const ctx = { now: 0, random: () => 0 };
const AVA = '00000000-0000-4000-8000-000000000001';
const BEN = '00000000-0000-4000-8000-000000000002';
const workspace = (draft = quiz) => new Workspace('programme', draft, () => null);

describe('the draft', () => {
	it('changes only through valid edits, and says what is wrong with others', () => {
		const w = workspace();
		const before = w.draft;
		const bad = { id: 'x', name: 'X', enabled: true, event: { on: 'full-moon' } };
		expect(() => w.run('put', { part: 'rules', items: [bad] })).toThrow(/nothing was changed/);
		expect(w.draft).toBe(before);
		expect(() => w.run('remove', { part: 'widgets', ids: ['nope'] })).toThrow(/controls/);

		w.run('set_fields', { name: 'Pub quiz' });
		w.run('add_rows', { table: 'questions', rows: [['Two and two?', 4]] });
		expect(w.draft.name).toBe('Pub quiz');
		expect(w.draft.tables[0]?.rows.at(-1)).toMatchObject({
			id: 'r9',
			cells: { question: 'Two and two?', answer: 4, 'option-1': null },
		});
		expect(before.tables[0]?.rows).toHaveLength(8);
	});

	it('points out names that lead nowhere', () => {
		const w = workspace();
		expect(w.run('remove', { part: 'rules', ids: ['mark'] })).toContain(
			'Nothing happens when "mark" is pressed',
		);
		for (const { programme } of BUILT_IN) expect(warningsIn(programme)).toEqual([]);
	});

	it('is merged with what the host changed meanwhile', () => {
		const w = workspace();
		w.run('remove', { part: 'rules', ids: ['restart'] });
		w.run('set_fields', { description: 'By Claude' });
		const [first, ...others] = quiz.rules;
		if (!first) throw new Error('No rules');
		const host: Programme = {
			...quiz,
			name: 'By the host',
			rules: [{ ...first, name: 'Host’s name' }, ...others, { ...first, id: 'new', name: 'New' }],
		};
		const merged = mergeChanges(quiz, w.draft, host);
		expect(merged).toMatchObject({ name: 'By the host', description: 'By Claude' });
		expect(merged.rules.map((r) => r.id)).toEqual([
			...quiz.rules.map((r) => r.id).filter((id) => id !== 'restart'),
			'new',
		]);
		expect(merged.rules[0]?.name).toBe('Host’s name');
	});

	it('is described change by change', () => {
		const w = workspace();
		w.run('remove', { part: 'rules', ids: ['restart'] });
		w.run('add_rows', { table: 'questions', rows: [['Q', 'A']] });
		w.run('set_fields', { name: 'New' });
		expect(listChanges(quiz, w.draft).map((c) => c.text)).toEqual([
			'Change the name',
			'Delete rule “Start again”',
			'Change table “Questions” (9 rows)',
		]);
		expect(outline(quiz)).toContain('questions “Questions”: 8 rows of question, answer');
	});
});

describe('rehearsing', () => {
	it('plays a programme and reports what everyone sees', () => {
		const report = rehearse(quiz, 2, [
			{ do: 'host', press: 'Next question' },
			{ do: 'player', name: 'Ava', type: 'tokyo' },
			{ do: 'look' },
			{ do: 'host', press: 'Mark' },
		]);
		expect(report).toContain('Text answer “What is the capital of Japan?”');
		expect(report).toContain('1 of 2 answered');
		const end = report.slice(report.indexOf('At the end'));
		expect(end).toContain("Ava's phone:\n  Right!: Tokyo");
		expect(end).toContain('"player:Ava":{"answer":"tokyo","right":true,"score":1}');
	});

	it('plays every ready-made game’s first round without errors', () => {
		const games: Record<string, Parameters<typeof rehearse>[2]> = {
			'category-board': [
				{ do: 'host', press: '200' },
				{ do: 'host', press: 'Open buzzers' },
				{ do: 'player', name: 'Ben', buzz: true },
				{ do: 'host', press: 'Right' },
			],
			'closest-wins': [
				{ do: 'host', press: 'Next question' },
				{ do: 'player', name: 'Ava', type: 300 },
				{ do: 'host', press: 'Reveal' },
			],
			'draw-and-vote': [
				{ do: 'host', press: 'Next drawing' },
				{ do: 'player', name: 'Ava', draw: true },
				{ do: 'player', name: 'Ben', draw: true },
				{ do: 'host', press: 'Start voting' },
				{ do: 'player', name: 'Ava', press: 'This one' },
				{ do: 'host', press: 'Show the results' },
			],
		};
		for (const [id, steps] of Object.entries(games))
			expect(rehearse(builtIn(id), 3, steps)).not.toMatch(/Error|couldn't|ignored/);
	});

	it('says what there was instead when a step can’t be done', () => {
		const report = rehearse(quiz, 2, [{ do: 'host', press: 'Launch' }, { do: 'look' }]);
		expect(report).toContain("no button “Launch” to press. There's: Next question");
		expect(report).not.toContain('Step 2');
	});
});

describe('a live game', () => {
	function live(): GameState {
		const actions = [
			{
				type: 'roster',
				players: [
					{ userId: AVA, name: 'Sam' },
					{ userId: BEN, name: 'Sam' },
				],
			},
			{ type: 'create-tag', name: 'spy', definition: { visibility: 'self' } },
			{ type: 'tag', on: { player: AVA }, tag: 'spy', add: true },
			{ type: 'set-data', subject: { player: AVA }, key: 'word', value: 'banana' },
			{ type: 'award', subjects: [{ player: AVA }], points: 5 },
			{
				type: 'manual',
				action: { type: 'push', widget: { kind: 'text', body: 'You are a spy' }, targets: [AVA] },
			},
		] as const;
		return actions.reduce<GameState>((s, a) => reduceGame(s, a, ctx).state, {
			...stateFromProgramme(quiz),
		});
	}

	it('is read with players by name, and no ids', () => {
		const text = describeGame(live(), false);
		expect(text).toContain('- Sam: spy');
		expect(text).toContain('- Sam#2: no tags');
		expect(text).toContain('player:Sam: {"word":"banana","score":5}');
		expect(text).not.toContain(AVA);
	});

	it('keeps its secrets when the host is playing too', () => {
		const text = describeGame(live(), true);
		expect(text).toContain('"score":5');
		expect(text).not.toMatch(/spy|banana/);
	});

	it('is fixed in one step that one undo takes back', () => {
		const before = live();
		const actions = toHostFixes(before, [
			{ do: 'set', of: 'player:Sam', key: 'score', value: 0 },
			{ do: 'set', of: 'player:Sam#2', key: 'score', value: 5 },
			{ do: 'clear-screens' },
		]);
		const fixed = reduceGame(before, { type: 'fix', label: 'swap', actions }, ctx).state;
		expect(scoreOf(fixed, { player: AVA })).toBe(0);
		expect(scoreOf(fixed, { player: BEN })).toBe(5);
		expect(fixed.manual.prompts).toEqual([]);
		const undone = reduceGame(fixed, { type: 'undo' }, ctx).state;
		expect(scoreOf(undone, { player: AVA })).toBe(5);
		expect(undone.manual.prompts).toHaveLength(1);
		expect(() =>
			toHostFixes(before, [{ do: 'set', of: 'player:Alex', key: 'score', value: 1 }]),
		).toThrow(/Players: Sam, Sam#2/);
	});
});

describe('the conversation', () => {
	const usage = { input_tokens: 1_000_000, output_tokens: 0 } as Anthropic.Usage;
	const say = (text: string) =>
		({ stop_reason: 'end_turn', usage, content: [{ type: 'text', text }] }) as Anthropic.Message;
	const use = (name: string, input: object) =>
		({
			stop_reason: 'tool_use',
			usage,
			content: [{ type: 'tool_use', id: `t-${name}`, name, input }],
		}) as unknown as Anthropic.Message;

	function scripted(...replies: Anthropic.Message[]) {
		const seen: Anthropic.MessageParam[][] = [];
		const provider: AiProvider = {
			send: ({ messages }) => {
				seen.push(structuredClone(messages));
				const next = replies.shift();
				return next ? Promise.resolve(next) : Promise.reject(new Error('Nothing more to say'));
			},
		};
		return { provider, seen };
	}
	const options = (provider: AiProvider): TurnOptions => ({
		provider,
		model: 'claude-opus-5-6',
		mode: 'programme',
		signal: new AbortController().signal,
		onText: () => undefined,
		onTextDone: () => undefined,
		onActivity: () => undefined,
		onCost: () => undefined,
		untilReconnected: () => Promise.resolve(),
	});
	const start = (o: Partial<TurnStart> = {}) =>
		startTurn({
			mode: 'programme',
			messages: [],
			request: 'Rename it',
			current: quiz,
			pending: null,
			game: () => null,
			...o,
		});

	it('works on the draft until done, telling Claude what went wrong', async () => {
		const { provider, seen } = scripted(
			use('set_fields', { name: '' }),
			use('set_fields', { name: 'Pub quiz' }),
			say('Renamed it.'),
		);
		let cost = 0;
		const result = await runTurn({ ...options(provider), onCost: (d) => (cost += d) }, start());
		expect(result.proposal?.changes.map((c) => c.text)).toEqual(['Change the name']);
		expect(result.proposal?.draft.name).toBe('Pub quiz');
		expect(quiz.name).toBe('Quiz night');
		expect(cost).toBeCloseTo(12);
		const [refused] = seen[1]?.at(-1)?.content as Anthropic.ToolResultBlockParam[];
		expect(refused).toMatchObject({ type: 'tool_result', is_error: true });
	});

	it('carries on from changes not yet accepted', async () => {
		const first = scripted(use('set_fields', { name: 'A' }), say('Done.'));
		const one = await runTurn(options(first.provider), start());
		const second = scripted(use('set_fields', { description: 'B' }), say('Done.'));
		const two = await runTurn(
			options(second.provider),
			start({ messages: one.messages, pending: one.proposal }),
		);
		expect(two.proposal?.changes.map((c) => c.text)).toEqual([
			'Change the name',
			'Change the description',
		]);
		// The conversation so far is only added to, or it couldn't be cached.
		expect(second.seen[0]?.slice(0, one.messages.length)).toEqual(one.messages);
	});

	/** Drops the connection on the given requests, counted from 1. */
	function dropping(provider: AiProvider, drops: (n: number) => boolean): AiProvider {
		let n = 0;
		return {
			send: (request) =>
				drops(++n) ? Promise.reject(new AiError('Gone.', 'dropped')) : provider.send(request),
		};
	}

	it('repeats a request when the connection drops', async () => {
		const { provider, seen } = scripted(use('set_fields', { name: 'A' }), say('Done.'));
		const waits: number[] = [];
		const result = await runTurn(
			{
				...options(dropping(provider, (n) => n === 2 || n === 3)),
				untilReconnected: (attempt) => {
					waits.push(attempt);
					return Promise.resolve();
				},
			},
			start(),
		);
		expect(waits).toEqual([1, 2]);
		expect(seen).toHaveLength(2);
		expect(result.proposal?.draft.name).toBe('A');
	});

	it('can be carried on with after giving up, without redoing what was finished', async () => {
		const { provider, seen } = scripted(use('set_fields', { name: 'A' }), say('Done.'));
		const turn = start();
		await expect(runTurn(options(dropping(provider, (n) => n > 1)), turn)).rejects.toThrow('Gone.');
		const result = await runTurn(options(provider), turn);
		expect(seen).toHaveLength(2);
		expect(result.proposal?.draft.name).toBe('A');
	});

	it('asks for smaller steps when a reply is cut short', async () => {
		const long = { ...use('set_fields', { name: 'Half' }), stop_reason: 'max_tokens' as const };
		const { provider, seen } = scripted(long, say('Done.'));
		const result = await runTurn(options(provider), start());
		expect(JSON.stringify(seen[1]?.at(-1))).toContain('Do less in each step');
		expect(result.proposal).toBeNull();
	});

	it('says which item is being written, from what has arrived so far', () => {
		expect(activityFor('put', {})).toBe('Writing things');
		const items = [{ id: 'a', name: 'Draw' }, { id: 'b', name: 'Vote' }, { id: 'c' }];
		expect(activityFor('put', { part: 'rules', items })).toBe('Writing rules (2): Vote');
	});

	it('proposes nothing when only a question was answered', async () => {
		const { provider } = scripted(say('Eight questions.'));
		expect((await runTurn(options(provider), start())).proposal).toBeNull();
	});
});

describe('what Claude is told', () => {
	it('includes the format itself', () => {
		const prompt = systemPrompt('game');
		for (const part of ["op: 'is-answer'", "el: 'when'", "do: 'record'", 'interface InfoWidget'])
			expect(prompt).toContain(part);
	});

	it('describes tools the API accepts', () => {
		for (const mode of ['programme', 'game'] as const) {
			for (const tool of toolsFor(mode)) {
				expect(tool.name).toMatch(/^[a-z_]{1,64}$/);
				expect(tool.input_schema.type).toBe('object');
				expect(JSON.stringify(tool.input_schema)).not.toContain('$schema');
			}
		}
	});
});
