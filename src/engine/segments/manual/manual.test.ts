import { describe, expect, it } from 'vitest';
import type { WidgetInput, WidgetSpec } from '../../../protocol/widgetSchemas';
import {
	initialManualState,
	manualPromptBlock,
	rankBuzzes,
	reduceManual,
	type ManualAction,
	type ManualState,
} from './index';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const C = 'cccccccc-0000-4000-8000-000000000003';

/** Apply actions in order, each at the given host time. */
function run(state: ManualState, ...steps: [number, ManualAction][]) {
	let wakeAt: number | undefined;
	for (const [now, action] of steps) {
		const result = reduceManual(state, action, { now, matches: noSelectors });
		state = result.state;
		wakeAt = result.wakeAt;
	}
	return { state, wakeAt };
}

const push = (widget: WidgetSpec, targets: 'all' | string[] = 'all'): ManualAction => ({
	type: 'push',
	widget,
	targets,
});

const input = (from: string, i: WidgetInput, receivedAt: number, promptId = 1): ManualAction => ({
	type: 'input',
	from,
	promptId,
	input: i,
	receivedAt,
});

const buzz = (from: string, at: number, receivedAt: number) =>
	input(from, { kind: 'buzz', at }, receivedAt);

/** Selector targeting is resolved by the game; these tests use 'all' and lists. */
const noSelectors = () => false;

const view = (state: ManualState, userId: string) =>
	manualPromptBlock(state, userId, noSelectors, () => ({ kind: 'custom', children: [] }));

const buzzerState = (state: ManualState, userId: string) => {
	const block = view(state, userId);
	return block?.state.kind === 'buzzer' ? block.state.status : null;
};

describe('buzzer', () => {
	const start = () => run(initialManualState(), [0, push({ kind: 'buzzer' })]).state;

	it('awards the earliest press, not the first to arrive', () => {
		// B pressed first (t=120) but had a slow connection; A's press arrived first.
		const { state, wakeAt } = run(start(), [150, buzz(A, 140, 150)], [200, buzz(B, 120, 200)]);
		expect(wakeAt).toBe(450); // first arrival + 300 ms window
		expect(state.prompts.at(-1)?.buzz.winner).toBeNull();

		const judged = run(state, [450, { type: 'tick' }]).state;
		expect(judged.prompts.at(-1)?.buzz.winner).toBe(B);
		expect(buzzerState(judged, B)).toBe('won');
		expect(buzzerState(judged, A)).toBe('lost');
		expect(buzzerState(judged, C)).toBe('lost');
	});

	it('does not judge before the window closes', () => {
		const { state } = run(start(), [150, buzz(A, 140, 150)], [300, { type: 'tick' }]);
		expect(state.prompts.at(-1)?.buzz.winner).toBeNull();
		expect(buzzerState(state, A)).toBe('pressed');
		expect(buzzerState(state, B)).toBe('armed');
	});

	it('presses arriving after the window cannot win, however early they claim to be', () => {
		const { state } = run(
			start(),
			[150, buzz(A, 140, 150)],
			[460, buzz(B, 10, 460)],
			[460, { type: 'tick' }],
		);
		expect(state.prompts.at(-1)?.buzz.winner).toBe(A);
	});

	it('clamps claimed times to when the buzzer opened and when the press arrived', () => {
		// B claims to have pressed before the buzzer even opened (t=100).
		const s = run(initialManualState(), [100, push({ kind: 'buzzer' })]).state;
		const { state } = run(
			s,
			[150, buzz(A, 110, 150)],
			[160, buzz(B, 0, 160)],
			[460, { type: 'tick' }],
		);
		// B is clamped to 100 (the opening time), so still wins: they did press first possible.
		expect(state.prompts.at(-1)?.buzz.presses.find((p) => p.userId === B)?.at).toBe(100);
		// Claims from the future are clamped to arrival time.
		const future = run(s, [150, buzz(A, 99999, 150)]).state;
		expect(future.prompts.at(-1)?.buzz.presses[0]?.at).toBe(150);
	});

	it('uses arrival order when timestamps are not trusted', () => {
		const s = run(initialManualState({ trustTimestamps: false }), [
			0,
			push({ kind: 'buzzer' }),
		]).state;
		const { state } = run(
			s,
			[150, buzz(A, 140, 150)],
			[200, buzz(B, 120, 200)],
			[450, { type: 'tick' }],
		);
		expect(state.prompts.at(-1)?.buzz.winner).toBe(A);
	});

	it('ignores duplicate presses, stale prompts and players not targeted', () => {
		const s = run(initialManualState(), [0, push({ kind: 'buzzer' }, [A])]).state;
		const { state } = run(
			s,
			[10, buzz(A, 10, 10)],
			[20, buzz(A, 5, 20)],
			[20, buzz(B, 5, 20)],
			[20, input(A, { kind: 'buzz', at: 1 }, 20, 99)],
		);
		expect(state.prompts.at(-1)?.buzz.presses).toHaveLength(1);
		expect(view(state, B)).toBeNull();
	});

	it('re-arm keeps the previous winner out and opens it for everyone else', () => {
		const judged = run(start(), [10, buzz(A, 10, 10)], [310, { type: 'tick' }]).state;
		const rearmed = run(judged, [400, { type: 'rearm', promptId: 1 }]).state;
		expect(buzzerState(rearmed, A)).toBe('lost');
		expect(buzzerState(rearmed, B)).toBe('armed');

		const { state } = run(
			rearmed,
			[410, buzz(A, 410, 410)],
			[420, buzz(B, 420, 420)],
			[720, { type: 'tick' }],
		);
		expect(state.prompts.at(-1)?.buzz.winner).toBe(B);
	});

	it('locking stops new presses', () => {
		const { state } = run(start(), [10, { type: 'lock', promptId: 1 }], [20, buzz(A, 20, 20)]);
		expect(state.prompts.at(-1)?.buzz.presses).toHaveLength(0);
		expect(buzzerState(state, A)).toBe('locked');
	});
});

const ranks = (state: ManualState) => {
	const prompt = state.prompts.at(-1);
	if (!prompt) throw new Error('nothing showing');
	return rankBuzzes(prompt.buzz);
};

describe('buzz ranking for the host', () => {
	const start = () => run(initialManualState(), [0, push({ kind: 'buzzer' })]).state;
	const timed = (from: string, at: number, receivedAt: number, error?: number) =>
		input(from, { kind: 'buzz', at, ...(error !== undefined && { error }) }, receivedAt);

	it('lists presses in arrival order while judging, without deltas', () => {
		// B's press is earlier but arrives second: the list must not reshuffle.
		const { state } = run(start(), [150, timed(A, 140, 150)], [200, timed(B, 120, 200)]);
		expect(ranks(state)).toEqual([
			{ userId: A, winner: false, late: false, behindMs: null, tooCloseToCall: false },
			{ userId: B, winner: false, late: false, behindMs: null, tooCloseToCall: false },
		]);
	});

	it("shows everyone's time behind the winner once judged, late presses last", () => {
		const { state } = run(
			start(),
			[150, timed(A, 140, 150, 5)],
			[200, timed(B, 120, 200, 5)],
			[450, { type: 'tick' }],
			[600, timed(C, 590, 600, 5)],
		);
		expect(ranks(state)).toEqual([
			{ userId: B, winner: true, late: false, behindMs: 0, tooCloseToCall: false },
			{ userId: A, winner: false, late: false, behindMs: 20, tooCloseToCall: false },
			{ userId: C, winner: false, late: true, behindMs: 470, tooCloseToCall: false },
		]);
	});

	it("flags a gap within the devices' combined clock error as too close to call", () => {
		const { state } = run(
			start(),
			[150, timed(A, 140, 150, 15)],
			[160, timed(B, 160, 160, 10)],
			[450, { type: 'tick' }],
		);
		// 20 ms apart, but either clock could be off by 15 + 10 = 25 ms.
		expect(ranks(state)[1]).toMatchObject({
			userId: B,
			behindMs: 20,
			tooCloseToCall: true,
		});
	});

	it('never calls it too close without error bounds (arrival-order judging)', () => {
		const s = run(initialManualState({ trustTimestamps: false }), [
			0,
			push({ kind: 'buzzer' }),
		]).state;
		const { state } = run(
			s,
			[150, timed(A, 150, 150, 50)],
			[151, timed(B, 151, 151, 50)],
			[450, { type: 'tick' }],
		);
		expect(state.prompts.at(-1)?.buzz.presses[0]?.error).toBeUndefined();
		expect(ranks(state)[1]).toMatchObject({ behindMs: 1, tooCloseToCall: false });
	});
});

describe('responses', () => {
	it("records each player's latest answer until locked, and shows only their own", () => {
		const s = run(initialManualState(), [
			0,
			push({ kind: 'text-input', prompt: 'Name a fruit', maxLength: 5 }),
		]).state;
		const { state } = run(
			s,
			[1, input(A, { kind: 'text', value: 'apple' }, 1)],
			[2, input(B, { kind: 'text', value: 'banana split' }, 2)],
			[3, input(A, { kind: 'text', value: 'pear' }, 3)],
			[4, { type: 'lock', promptId: 1 }],
			[5, input(A, { kind: 'text', value: 'kiwi' }, 5)],
		);
		expect(state.prompts.at(-1)?.responses).toEqual({
			[A]: { kind: 'text', value: 'pear' },
			// Trimmed to the widget's limit.
			[B]: { kind: 'text', value: 'banan' },
		});
		expect(view(state, A)).toMatchObject({
			state: { kind: 'text-input', submitted: 'pear', locked: true },
		});
		// A's view contains nothing about B's answer.
		expect(JSON.stringify(view(state, A))).not.toContain('banan');
	});

	it('rejects choice indexes outside the options', () => {
		const s = run(initialManualState(), [
			0,
			push({ kind: 'choice', prompt: '?', options: ['x', 'y'] }),
		]).state;
		const { state } = run(
			s,
			[1, input(A, { kind: 'choice', index: 5 }, 1)],
			[2, input(B, { kind: 'choice', index: 1 }, 2)],
		);
		expect(state.prompts.at(-1)?.responses).toEqual({ [B]: { kind: 'choice', index: 1 } });
	});

	it('ignores input of the wrong kind for the widget', () => {
		const s = run(initialManualState(), [0, push({ kind: 'text', body: 'hi' })]).state;
		const { state } = run(s, [1, input(A, { kind: 'text', value: 'x' }, 1)], [2, buzz(A, 2, 2)]);
		expect(state.prompts.at(-1)?.responses).toEqual({});
		expect(state.prompts.at(-1)?.buzz.presses).toEqual([]);
	});
});

describe('editing what is showing', () => {
	it('keeps the prompt, its answers and its buzzes', () => {
		const s = run(
			initialManualState(),
			[0, push({ kind: 'text-input', prompt: 'Name a famus horse', maxLength: 140 })],
			[1, input(A, { kind: 'text', value: 'Phar Lap' }, 1)],
		).state;
		const { state } = run(s, [
			2,
			{
				type: 'update',
				promptId: 1,
				widget: { kind: 'text-input', prompt: 'Name a famous horse', maxLength: 140 },
				targets: 'all',
			},
		]);
		expect(state.prompts.at(-1)?.id).toBe(1);
		expect(state.prompts.at(-1)?.widget).toMatchObject({ prompt: 'Name a famous horse' });
		expect(state.prompts.at(-1)?.responses[A]).toEqual({ kind: 'text', value: 'Phar Lap' });
		// Late answers to the same prompt still count.
		const later = run(state, [3, input(B, { kind: 'text', value: 'Black Beauty' }, 3)]).state;
		expect(later.prompts.at(-1)?.responses[B]).toEqual({ kind: 'text', value: 'Black Beauty' });
	});

	it('drops answers the edit made invalid', () => {
		const s = run(
			initialManualState(),
			[0, push({ kind: 'choice', prompt: '?', options: ['a', 'b', 'c'] })],
			[1, input(A, { kind: 'choice', index: 0 }, 1)],
			[2, input(B, { kind: 'choice', index: 2 }, 2)],
		).state;
		const { state } = run(s, [
			3,
			{
				type: 'update',
				promptId: 1,
				widget: { kind: 'choice', prompt: '?', options: ['a', 'b'] },
				targets: 'all',
			},
		]);
		expect(state.prompts.at(-1)?.responses).toEqual({ [A]: { kind: 'choice', index: 0 } });
	});

	it('refuses a different widget kind', () => {
		const s = run(initialManualState(), [0, push({ kind: 'text', body: 'tpyo' })]).state;
		expect(
			run(s, [1, { type: 'update', promptId: 1, widget: { kind: 'buzzer' }, targets: 'all' }])
				.state,
		).toBe(s);
	});
});

describe('different prompts for different players', () => {
	const message = (body: string): WidgetSpec => ({ kind: 'text', body });

	it('shows each player the newest prompt aimed at them', () => {
		const { state } = run(
			initialManualState(),
			[0, push({ kind: 'buzzer', label: 'Foo' }, [A])],
			[1, push({ kind: 'buzzer', label: 'Bar' }, [B])],
		);
		expect(state.prompts.map((p) => p.id)).toEqual([1, 2]);
		expect(view(state, A)?.widget).toEqual({ kind: 'buzzer', label: 'Foo' });
		expect(view(state, B)?.widget).toEqual({ kind: 'buzzer', label: 'Bar' });
		expect(view(state, C)).toBeNull();
	});

	it('drops prompts a newer one hides from everyone, and keeps the rest', () => {
		const { state } = run(
			initialManualState(),
			[0, push(message('one'), [A, B])],
			[1, push(message('two'), [C])],
			[2, push(message('three'), [A, B])],
		);
		expect(state.prompts.map((p) => p.id)).toEqual([2, 3]);
		const all = run(state, [3, push(message('four'))]).state;
		expect(all.prompts.map((p) => p.id)).toEqual([4]);
	});

	it('takes input only for the prompt the player is shown', () => {
		const { state } = run(
			initialManualState(),
			[0, push({ kind: 'buzzer' }, [A, B])],
			[1, push(message('you are the imposter'), [B])],
			[2, buzz(A, 2, 2)],
			[3, input(B, { kind: 'buzz', at: 3 }, 3, 1)],
		);
		expect(state.prompts[0]?.buzz.presses.map((p) => p.userId)).toEqual([A]);
	});

	it('judges each buzzer on its own', () => {
		const { state, wakeAt } = run(
			initialManualState(),
			[0, push({ kind: 'buzzer' }, [A])],
			[0, push({ kind: 'buzzer' }, [B])],
			[100, input(A, { kind: 'buzz', at: 100 }, 100, 1)],
			[200, input(B, { kind: 'buzz', at: 200 }, 200, 2)],
		);
		expect(wakeAt).toBe(500);
		const judged = run(state, [400, { type: 'tick' }]);
		expect(judged.state.prompts.map((p) => p.buzz.winner)).toEqual([A, null]);
		expect(judged.wakeAt).toBe(500);
		const both = run(judged.state, [500, { type: 'tick' }]).state;
		expect(both.prompts.map((p) => p.buzz.winner)).toEqual([A, B]);
	});

	it('clears one prompt or all of them', () => {
		const { state } = run(
			initialManualState(),
			[0, push(message('a'), [A])],
			[0, push(message('b'), [B])],
		);
		expect(run(state, [1, { type: 'clear', promptId: 1 }]).state.prompts.map((p) => p.id)).toEqual([
			2,
		]);
		expect(run(state, [1, { type: 'clear' }]).state.prompts).toEqual([]);
	});
});

describe('staged scenes', () => {
	it('shows nothing until published, then replaces everything at once', () => {
		const { state } = run(
			initialManualState(),
			[0, push({ kind: 'buzzer' })],
			[1, { type: 'stage', widget: { kind: 'text', body: 'You are the imposter' }, targets: [A] }],
			[
				2,
				{
					type: 'stage',
					widget: { kind: 'text-input', prompt: 'Describe it', maxLength: 50 },
					targets: [B, C],
				},
			],
		);
		expect(state.staged).toHaveLength(2);
		expect(view(state, A)?.widget.kind).toBe('buzzer');

		const published = run(state, [3, { type: 'publish' }]).state;
		expect(published.staged).toEqual([]);
		expect(published.prompts.map((p) => p.id)).toEqual([2, 3]);
		expect(view(published, A)?.widget).toEqual({ kind: 'text', body: 'You are the imposter' });
		expect(view(published, C)?.widget.kind).toBe('text-input');
	});

	it('edits and removes staged prompts', () => {
		const staged = run(initialManualState(), [
			0,
			{ type: 'stage', widget: { kind: 'buzzer' }, targets: 'all' },
		]).state;
		const edited = run(staged, [
			1,
			{ type: 'update-staged', stagedId: 1, widget: { kind: 'buzzer', label: 'Go' }, targets: [A] },
		]).state;
		expect(edited.staged).toEqual([
			{ id: 1, widget: { kind: 'buzzer', label: 'Go' }, targets: [A] },
		]);
		expect(run(edited, [2, { type: 'unstage', stagedId: 1 }]).state.staged).toEqual([]);
		expect(run(initialManualState(), [0, { type: 'publish' }]).state).toEqual(initialManualState());
	});
});
