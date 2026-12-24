import { describe, expect, it } from 'vitest';
import {
	gameViewFor,
	reduceGame,
	screenViewFor,
	scoreOf,
	widgetContent,
	type GameAction,
	type GameState,
} from '../../game';
import type { WidgetNode } from '../../../protocol/customWidget';
import type { WidgetInput } from '../../../protocol/widgetSchemas';
import { ViewSchema } from '../../../protocol/messages';
import { parseProgramme, stateFromProgramme, type Programme } from '..';
import { BUILT_IN } from '.';

const ID = {
	Ava: '00000000-0000-4000-8000-000000000001',
	Ben: '00000000-0000-4000-8000-000000000002',
	Cleo: '00000000-0000-4000-8000-000000000003',
} as const;
type Player = keyof typeof ID;

function find(id: string): Programme {
	const found = BUILT_IN.find((b) => b.id === id);
	if (!found) throw new Error(id);
	return found.programme;
}

function flatten(nodes: readonly WidgetNode[]): WidgetNode[] {
	return nodes.flatMap((n) => ('children' in n ? [n, ...flatten(n.children)] : [n]));
}

/** Plays a programme the way people do: by pressing what's on their screens. */
class Table {
	state: GameState;
	private now = 0;

	constructor(programme: Programme) {
		this.state = stateFromProgramme(programme);
		this.do({
			type: 'roster',
			players: Object.entries(ID).map(([name, userId]) => ({ name, userId })),
		});
	}

	do(action: GameAction) {
		this.now += 1000;
		this.state = reduceGame(this.state, action, { now: this.now, random: () => 0 }).state;
	}

	private get players() {
		return Object.entries(ID).map(([name, userId]) => ({ name, userId, avatar: null }));
	}

	host(label: string, nth = 0) {
		const nodes = flatten(widgetContent(this.state, 'controls', null).children);
		const button = nodes.filter((n) => n.el === 'button' && n.label === label)[nth];
		if (button?.el !== 'button') {
			const labels = nodes.flatMap((n) => (n.el === 'button' ? [n.label] : []));
			throw new Error(`No "${label}"; there's ${labels.join(', ')}`);
		}
		this.do({ type: 'use-control', widget: 'controls', id: button.id });
	}

	phone(player: Player) {
		const view = gameViewFor(ID[player], { game: this.state, players: this.players });
		expect(ViewSchema.safeParse(view).error).toBeUndefined();
		return view.screen === 'layout' ? view.blocks.find((b) => b.kind === 'prompt') : undefined;
	}

	send(player: Player, input: WidgetInput) {
		const prompt = this.phone(player);
		if (!prompt) throw new Error(`${player} isn't being asked anything`);
		this.do({
			type: 'manual',
			action: {
				type: 'input',
				from: ID[player],
				promptId: prompt.promptId,
				input,
				receivedAt: this.now + 1000,
			},
		});
	}

	buzz(player: Player) {
		this.send(player, { kind: 'buzz', at: this.now });
		this.do({ type: 'tick' });
	}

	/** All the text on the shared screen. */
	get tv(): string {
		const view = screenViewFor({ game: this.state, players: this.players });
		expect(ViewSchema.safeParse(view).error).toBeUndefined();
		if (view.screen !== 'shared' || view.content?.kind !== 'custom') return '';
		return flatten(view.content.children)
			.flatMap((n) => (n.el === 'text' ? [n.text] : []))
			.join(' | ');
	}

	score(player: Player) {
		return scoreOf(this.state, { player: ID[player] });
	}
}

describe('built-in programmes', () => {
	it.each(BUILT_IN)('$id is a valid programme', ({ programme }) => {
		expect(parseProgramme(JSON.parse(JSON.stringify(programme)))).toEqual({ ok: true, programme });
	});

	it.each(BUILT_IN)('$id runs without script errors from the start', ({ programme }) => {
		const table = new Table(programme);
		expect(JSON.stringify(table.state.script.log)).not.toMatch(/error/i);
	});
});

describe('category board', () => {
	it('is played on the shared screen, with phones as buzzers', () => {
		const table = new Table(find('category-board'));
		expect(table.tv).toContain('Space');
		expect(table.phone('Ava')).toBeUndefined();

		table.host('200');
		expect(table.tv).toContain('The galaxy we live in');
		expect(table.tv).not.toContain('Milky Way');
		// Nobody can buzz while the host is reading.
		expect(table.phone('Ava')).toBeUndefined();

		table.host('Open buzzers');
		table.buzz('Ava');
		expect(table.tv).toContain('Ava');
		table.host('Wrong');
		expect(table.score('Ava')).toBe(-200);
		expect(table.phone('Ava')?.state).toEqual({ kind: 'buzzer', status: 'lost' });

		table.buzz('Ben');
		table.host('Right');
		expect(table.score('Ben')).toBe(200);
		expect(table.tv).toContain('Milky Way');

		table.host('Back to the board');
		const used = flatten(widgetContent(table.state, 'controls', null).children).filter(
			(n) => n.el === 'button' && n.disabled,
		);
		expect(used).toHaveLength(1);
	});

	it('gives points to the team when there are teams', () => {
		const table = new Table(find('category-board'));
		table.do({ type: 'make-teams', names: ['red', 'blue'] });
		table.do({ type: 'move-to', player: ID.Ava, tag: 'team::red' });
		table.host('100');
		table.host('Open buzzers');
		table.buzz('Ava');
		table.host('Right');
		expect(scoreOf(table.state, { tag: 'team::red' })).toBe(100);
		expect(table.score('Ava')).toBe(0);
	});

	it("can leave wrong answers' points alone, and undoes a judgement in one step", () => {
		const table = new Table(find('category-board'));
		table.do({ type: 'set-data', subject: 'game', key: 'deduct', value: false, label: 'x' });
		table.host('100');
		table.host('Open buzzers');
		table.buzz('Ava');
		table.host('Wrong');
		expect(table.score('Ava')).toBe(0);
		table.do({ type: 'undo' });
		expect(table.tv).toContain('Ava');
	});
});

describe('quiz night', () => {
	it('marks typed answers forgivingly and scores them', () => {
		const table = new Table(find('quiz-night'));
		table.host('Next question');
		table.send('Ava', { kind: 'text', value: ' tokyo!' });
		table.send('Ben', { kind: 'text', value: 'Kyoto' });
		expect(table.tv).toContain('2 of 3 answered');
		expect(table.tv).not.toContain('Tokyo');
		table.host('Mark');
		expect([table.score('Ava'), table.score('Ben'), table.score('Cleo')]).toEqual([1, 0, 0]);
		expect(table.tv).toContain('Tokyo');
		expect(table.phone('Ava')?.widget).toMatchObject({ title: 'Right!' });
		expect(table.phone('Cleo')?.widget).toMatchObject({ title: 'Not this time' });

		table.host('✗ Ben: Kyoto');
		expect(table.score('Ben')).toBe(1);
		table.host('✓ Ben: Kyoto');
		expect(table.score('Ben')).toBe(0);
	});

	it('offers options when a question has them', () => {
		const table = new Table(find('quiz-night'));
		for (let i = 0; i < 3; i++) {
			table.host('Next question');
			if (i < 2) table.host('Mark');
		}
		expect(table.phone('Ava')?.widget).toMatchObject({
			kind: 'choice',
			options: ['Venus', 'Mars', 'Jupiter', 'Mercury'],
		});
		table.send('Ava', { kind: 'choice', index: 1 });
		table.host('Mark');
		expect(table.score('Ava')).toBe(1);
	});

	it('runs out of questions, and starts again', () => {
		const table = new Table(find('quiz-night'));
		for (let i = 0; i < 8; i++) table.host('Next question');
		expect(() => {
			table.host('Next question');
		}).toThrow(/there's/);
		table.host('Start again');
		table.host('Next question');
		expect(table.tv).toContain('Question 1 of 8');
	});
});

describe('draw and vote', () => {
	const scribble = (ink: number) => ({
		kind: 'drawing' as const,
		drawing: { strokes: [{ tool: 'pen' as const, ink, points: 'AAAABC' }] },
	});

	it('collects drawings, votes without names, and reveals who drew what', () => {
		const table = new Table(find('draw-and-vote'));
		table.host('Next drawing');
		table.send('Ava', scribble(1));
		table.send('Ben', scribble(2));
		expect(table.tv).toContain('2 of 3 have sent a drawing');
		table.host('Start voting');
		expect(table.tv).not.toMatch(/Ava.*vote/);

		// Ava can vote for Ben's drawing, but isn't offered her own.
		const ballot = table.phone('Ava')?.widget;
		if (ballot?.kind !== 'custom') throw new Error('No ballot');
		const nodes = flatten(ballot.children);
		expect(nodes.filter((n) => n.el === 'picture')).toEqual([{ el: 'picture', picture: 'pic-2' }]);
		const press = (player: Player, nth = 0) => {
			const widget = table.phone(player)?.widget;
			const buttons =
				widget?.kind === 'custom' ? flatten(widget.children).filter((n) => n.el === 'button') : [];
			const button = buttons[nth];
			if (button?.el !== 'button') throw new Error(`${player} has nothing to press`);
			table.send(player, { kind: 'control', id: button.id });
		};
		press('Ava');
		press('Cleo', 1);
		expect(() => {
			press('Ava');
		}).toThrow(/nothing to press/);

		table.host('Show the results');
		expect([table.score('Ava'), table.score('Ben')]).toEqual([0, 2]);
		expect(table.tv).toContain('2 votes');
		const [first] = table.state.history.entries.filter((e) => e.picture);
		expect(first).toMatchObject({ text: 'Ben: 2 votes', picture: 'pic-2' });
	});
});

describe('closest wins', () => {
	function guess(over: boolean, guesses: Partial<Record<Player, number>>) {
		const table = new Table(find('closest-wins'));
		table.do({ type: 'set-data', subject: 'game', key: 'no-over', value: over, label: 'x' });
		table.host('Next question'); // 330
		for (const [name, value] of Object.entries(guesses))
			table.send(name as Player, { kind: 'number', value });
		table.host('Reveal');
		return table;
	}

	it('goes to the closest without going over', () => {
		const table = guess(true, { Ava: 200, Ben: 331, Cleo: 300 });
		expect([table.score('Ava'), table.score('Ben'), table.score('Cleo')]).toEqual([0, 0, 1]);
		expect(table.phone('Ben')?.widget).toMatchObject({ title: 'Over!' });
		expect(table.phone('Cleo')?.widget).toMatchObject({ title: 'Closest!' });
	});

	it('goes to the closest either way when going over is allowed, and ties share', () => {
		const table = guess(false, { Ava: 329, Ben: 331 });
		expect([table.score('Ava'), table.score('Ben'), table.score('Cleo')]).toEqual([1, 1, 0]);
		expect(table.phone('Cleo')?.widget).toMatchObject({ title: 'Not this time' });
	});

	it('has no winner when everyone goes over', () => {
		const table = guess(true, { Ava: 400 });
		expect(table.score('Ava')).toBe(0);
		expect(table.tv).toContain('Ava: 400');
	});
});
