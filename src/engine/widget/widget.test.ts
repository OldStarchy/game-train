import { describe, expect, it } from 'vitest';
import { gameViewFor, initialGameState, reduceGame, screenViewFor, type GameState } from '../game';
import { parseProgramme } from '../programme';
import type { Expr } from '../script';
import { controlPressed, resolveWidget, WidgetDefSchema, type Element, type WidgetDef } from '.';

const AVA = '00000000-0000-4000-8000-000000000001';
const BEN = '00000000-0000-4000-8000-000000000002';
const t = (value: string): Expr => ({ op: 'text', value });
const me: Expr = { op: 'event-player' };
const def = (...children: Element[]): WidgetDef => ({ id: 'w', name: 'W', children });

function game(parts: Partial<GameState> = {}): GameState {
	return {
		...initialGameState(),
		roster: [
			{ userId: AVA, name: 'Ava' },
			{ userId: BEN, name: 'Ben' },
		],
		...parts,
	};
}

const button = (
	name: string,
	extra: Partial<Extract<Element, { el: 'button' }>> = {},
): Element => ({
	el: 'button',
	name,
	label: t(name),
	value: null,
	disabled: null,
	color: null,
	...extra,
});

describe('resolveWidget', () => {
	it('evaluates for whoever is looking', () => {
		const w = def({ el: 'text', text: { op: 'name', of: me }, size: 'normal', color: null });
		expect(resolveWidget(w, AVA, game()).children).toEqual([
			{ el: 'text', text: 'Ava', size: 'normal' },
		]);
		expect(resolveWidget(w, null, game()).children).toEqual([
			{ el: 'text', text: '', size: 'normal' },
		]);
	});

	it("keeps a control's id as the list around it changes", () => {
		const w = def({
			el: 'each',
			in: { op: 'players', selector: '' },
			as: 'p',
			children: [button('pick', { value: { op: 'item', name: 'p' } })],
		});
		const all = resolveWidget(w, null, game());
		const alone = resolveWidget(w, null, game({ roster: [{ userId: BEN, name: 'Ben' }] }));
		const [only] = alone.controls.keys();
		expect(only).toBeDefined();
		expect(controlPressed(all, only ?? '', undefined)?.value).toEqual({ player: BEN });
	});

	it("ignores disabled buttons, unknown controls and numbers that aren't", () => {
		const w = def(button('off', { disabled: { op: 'bool', value: true } }), {
			el: 'field',
			name: 'n',
			label: t('n'),
			type: 'number',
			value: null,
		});
		const resolved = resolveWidget(w, AVA, game());
		expect(controlPressed(resolved, '/0', undefined)).toBeNull();
		expect(controlPressed(resolved, '/1', 'lots')).toBeNull();
		expect(controlPressed(resolved, '/1', ' 12 ')).toMatchObject({ name: 'n', value: 12 });
		expect(controlPressed(resolved, '/9', undefined)).toBeNull();
	});

	it('stops lists within lists from running away', () => {
		let element: Element = { el: 'text', text: t('x'), size: 'normal', color: null };
		for (let i = 0; i < 12; i++) {
			element = {
				el: 'each',
				in: { op: 'players', selector: '' },
				as: `p${String(i)}`,
				children: [element, element],
			};
		}
		const roster = Array.from({ length: 20 }, (_, i) => ({ userId: `u${String(i)}`, name: 'P' }));
		expect(resolveWidget(def(element), null, game({ roster })).children.length).toBeLessThan(501);
	});

	it('rejects widgets nested too deeply', () => {
		let element: Element = { el: 'text', text: t('x'), size: 'normal', color: null };
		for (let i = 0; i < 60; i++)
			element = { el: 'stack', dir: 'column', color: null, children: [element] };
		expect(WidgetDefSchema.safeParse(def(element)).success).toBe(false);
	});
});

describe('controls on phones', () => {
	const ctx = { now: 0, random: () => 0 };
	function playing() {
		const state = game({
			widgets: [def(button('take', { value: { op: 'number', value: 5 } }))],
			script: {
				...initialGameState().script,
				rules: [
					{
						id: 'take',
						name: 'Take',
						enabled: true,
						event: { on: 'control', name: 'take' },
						conditions: [],
						actions: [{ do: 'add', of: me, key: 'score', amount: { op: 'event-value' } }],
					},
				],
			},
		});
		return reduceGame(
			state,
			{
				type: 'manual',
				action: { type: 'push', widget: { kind: 'custom', widget: 'w' }, targets: [AVA] },
			},
			ctx,
		).state;
	}
	const press = (state: GameState, from: string) =>
		reduceGame(
			state,
			{
				type: 'manual',
				action: {
					type: 'input',
					from,
					promptId: 1,
					input: { kind: 'control', id: '/0' },
					receivedAt: 0,
				},
			},
			ctx,
		).state;

	it("run rules for the player who pressed, and only if they're shown them", () => {
		const state = playing();
		expect(press(state, AVA).data[`player:${AVA}`]).toEqual({ score: 5 });
		expect(press(state, BEN).data[`player:${BEN}`]).toBeUndefined();
		expect(gameViewFor(BEN, { game: state, players: [] })).toMatchObject({ screen: 'layout' });
	});
});

describe('shared screens', () => {
	const players = [{ userId: AVA, name: 'Ava', avatar: null }];
	const ctx = { now: 0, random: () => 0 };

	it('mirror what everyone is asked, but not what is meant for one player', () => {
		const push = (state: GameState, targets: 'all' | 'screens' | string[], body: string) =>
			reduceGame(
				state,
				{ type: 'manual', action: { type: 'push', widget: { kind: 'text', body }, targets } },
				ctx,
			).state;
		let state = push(game(), 'all', 'Hello all');
		state = push(state, [AVA], 'You are the imposter');
		expect(screenViewFor({ game: state, players })).toMatchObject({
			content: { body: 'Hello all' },
		});
		state = push(state, 'screens', 'On the telly');
		expect(screenViewFor({ game: state, players })).toMatchObject({
			content: { body: 'On the telly' },
		});
		// Phones never see what's aimed at the screen.
		expect(JSON.stringify(gameViewFor(BEN, { game: state, players }))).not.toContain('telly');
	});

	it("aren't told secret tags", () => {
		let state = game({
			layout: [
				{
					id: 'who',
					query: { from: 'players', matching: '', with: 'traitor', select: ['name'] },
				},
			],
		});
		for (const visibility of ['everyone', 'holders', 'self', 'host'] as const) {
			state = {
				...state,
				tagNames: ['traitor'],
				tagDefs: { traitor: { visibility } },
				tags: { players: { [AVA]: ['traitor'] }, tags: {} },
			};
			const shown = JSON.stringify(screenViewFor({ game: state, players }));
			expect(shown.includes('Ava')).toBe(visibility === 'everyone');
		}
	});
});

describe('programmes from schema version 1', () => {
	it('gain empty tables, widgets, settings and guides', () => {
		const old = {
			schemaVersion: 1,
			name: 'Old',
			description: '',
			tags: { names: [], definitions: {}, onTags: {} },
			data: {},
			privateKeys: [],
			layout: [],
			admin: [],
			rules: [],
		};
		expect(parseProgramme(old)).toMatchObject({
			ok: true,
			programme: { schemaVersion: 3, tables: [], widgets: [], screen: null },
		});
	});
});
