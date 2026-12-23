import { describe, expect, it } from 'vitest';
import { reduceSetup, type GameAction } from '../game';
import {
	blankProgramme,
	BUILT_IN,
	programmeFromState,
	stateFromProgramme,
	type Programme,
} from '.';
import { describeChange } from './changes';
import { edit, MAX_STEPS_BACK, redo, startEditing, undo } from './history';

const quiz = (() => {
	const found = BUILT_IN.find((b) => b.id === 'quiz-night');
	if (!found) throw new Error('No quiz');
	return found.programme;
})();
const named = (name: string): Programme => ({ ...quiz, name });
const label = (next: Programme) => describeChange(quiz, next)?.label;
const act = (p: Programme, action: GameAction) =>
	programmeFromState(reduceSetup(stateFromProgramme(p), action, { now: 0 }), p);

describe('editing a programme', () => {
	it('goes back and forward through every edit', () => {
		let e = startEditing(quiz);
		e = edit(e, named('A'), 0);
		e = edit(e, { ...named('A'), description: 'B' }, 10);
		expect(e.past.map((s) => s.label)).toEqual(['name', 'description']);
		e = undo(undo(e));
		expect(e.present).toEqual(quiz);
		expect(undo(e)).toBe(e);
		e = redo(e);
		expect(e.present.name).toBe('A');
		expect(e.future.map((s) => s.label)).toEqual(['description']);
		// A new edit starts a new future.
		e = edit(e, named('C'), 20);
		expect(e.future).toEqual([]);
		expect(undo(e).present.name).toBe('A');
	});

	it('takes typing in one field as one step, until a pause', () => {
		let e = startEditing(quiz);
		for (const [i, name] of ['Q', 'Qu', 'Qui'].entries()) e = edit(e, named(name), i * 200);
		expect(e.past).toHaveLength(1);
		e = edit(e, named('Quiz!'), 10_000);
		expect(e.past).toHaveLength(2);
		// After going back, typing starts a new step rather than changing the old one.
		e = edit(undo(e), named('Quiz?'), 10_100);
		expect(undo(e).present.name).toBe('Qui');
	});

	it('ignores edits that change nothing, and forgets the oldest steps', () => {
		let e = startEditing(quiz);
		expect(edit(e, structuredClone(quiz), 0)).toBe(e);
		for (let i = 0; i < MAX_STEPS_BACK + 5; i++) e = edit(e, named(`N${String(i)}`), i * 10_000);
		expect(e.past).toHaveLength(MAX_STEPS_BACK);
	});
});

describe('naming changes', () => {
	it('says what was touched', () => {
		const [rule, ...rest] = quiz.rules;
		const [table] = quiz.tables;
		if (!rule || !table) throw new Error('Quiz has changed');
		expect(label({ ...quiz, rules: rest })).toBe(`delete rule ${rule.name}`);
		expect(label({ ...quiz, rules: [{ ...rule, enabled: false }, ...rest] })).toBe(
			`rule ${rule.name}`,
		);
		expect(label({ ...quiz, rules: [...rest, rule] })).toBe('order of rules');
		expect(label({ ...quiz, tables: [{ ...table, rows: table.rows.slice(2) }] })).toBe(
			'delete 2 rows in Questions',
		);
		expect(label({ ...quiz, name: 'x', description: 'y' })).toBe('several changes');
		expect(label(blankProgramme('Blank'))).toBe('several changes');
	});
});

describe('setting a game up', () => {
	it('never runs its rules, however half-built', () => {
		const p = act(quiz, {
			type: 'set-rules',
			rules: [
				{
					id: 'r',
					name: 'R',
					enabled: true,
					event: { on: 'ongoing' },
					conditions: [],
					actions: [
						{ do: 'set', of: { op: 'game' }, key: 'points', value: { op: 'number', value: 99 } },
					],
				},
			],
		});
		const next = act(p, {
			type: 'set-data',
			subject: 'game',
			key: 'other',
			value: 1,
			label: 'x',
		});
		expect(next.data.game).toEqual({ ...quiz.data.game, other: 1 });
	});

	it('gives back exactly the programme it was made from', () => {
		for (const { programme } of BUILT_IN) {
			expect(
				describeChange(programme, programmeFromState(stateFromProgramme(programme), programme)),
			).toBeNull();
		}
	});
});
