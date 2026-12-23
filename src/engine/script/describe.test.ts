import { describe, expect, it } from 'vitest';
import { BUILT_IN } from '../programme';
import { describeAction, describeExpr, describeRule, NO_NAMES } from './describe';
import type { Expr } from './schema';

const n = (value: number): Expr => ({ op: 'number', value });
const game: Expr = { op: 'game' };
const me: Expr = { op: 'event-player' };
const teams: Expr = { op: 'tags', pattern: 'team::*' };
const everyone: Expr = { op: 'players', selector: '' };
const get = (of: Expr, key: string): Expr => ({ op: 'get', of, key });
const compare = (a: Expr, fn: '==' | '>', b: Expr): Expr => ({ op: 'compare', fn, a, b });
const anyTeams = compare({ op: 'count', of: teams }, '>', n(0));

describe('rules as pseudo-code', () => {
	it('writes expressions the way they would be said', () => {
		expect(describeExpr(anyTeams)).toBe('count(team::*) > 0');
		expect(describeExpr(get(get(game, 'clue'), 'value'))).toBe('game.clue.value');
		expect(describeExpr(me, { ...NO_NAMES, me: 'viewer' })).toBe('viewer');
		expect(describeExpr({ op: 'sort', of: teams, key: 'score', lowest: false })).toBe(
			'sorted list of team::* by score, highest first',
		);
	});

	it('brackets what would otherwise be ambiguous', () => {
		const sum: Expr = { op: 'math', fn: '+', a: n(1), b: n(2) };
		expect(describeExpr({ op: 'math', fn: '*', a: sum, b: n(3) })).toBe('(1 + 2) × 3');
		const either: Expr = { op: 'or', of: [anyTeams, compare(get(game, 'open'), '==', game)] };
		expect(describeExpr({ op: 'not', of: either })).toBe(
			'not (count(team::*) > 0 or game.open is game)',
		);
	});

	it('groups an "or" within an "and"', () => {
		const open = compare(get(game, 'open'), '==', game);
		expect(
			describeExpr({
				op: 'and',
				of: [
					{ op: 'or', of: [anyTeams, open] },
					{ op: 'not', of: open },
				],
			}),
		).toBe('(count(team::*) > 0 or game.open is game) and (not (game.open is game))');
	});

	it('shortens a choice inside another expression to its outcomes', () => {
		const sides: Expr = { op: 'either', cond: anyTeams, then: teams, else: everyone };
		expect(describeExpr(sides)).toBe('if count(team::*) > 0 then team::* else players');
		expect(describeExpr({ op: 'count', of: sides })).toBe('count(team::* or players)');
		expect(describeExpr(get(sides, 'score'))).toBe('(team::* or players).score');
	});

	it("describes actions by themselves, not what's inside them", () => {
		expect(
			describeAction({ do: 'if', cond: anyTeams, then: [{ do: 'clear-screens' }], else: [] }),
		).toBe('If count(team::*) > 0');
		expect(describeAction({ do: 'add', of: me, key: 'score', amount: n(1) })).toBe(
			'Add 1 to player.score',
		);
		expect(describeAction({ do: 'call', rule: 'tell' })).toBe('Run rule tell');
	});

	it('describes what sets a rule off', () => {
		const rule = { id: 'r', name: 'R', enabled: true, conditions: [anyTeams], actions: [] };
		expect(describeRule({ ...rule, event: { on: 'buzzed' } })).toBe(
			'When a player buzzes in first, if count(team::*) > 0',
		);
		expect(describeRule({ ...rule, event: { on: 'ongoing' } })).toBe(
			'Whenever it becomes true that count(team::*) > 0',
		);
	});

	it('has words for everything in the built-in programmes', () => {
		for (const { programme } of BUILT_IN) {
			for (const rule of programme.rules) {
				for (const line of [describeRule(rule), ...rule.actions.map((a) => describeAction(a))]) {
					expect(line).not.toMatch(/undefined|\[object|\?/);
				}
			}
		}
	});
});
