// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { scoreOf, type GameState } from '../../engine/game';
import { BUILT_IN, stateFromProgramme } from '../../engine/programme';
import { useGameEngine } from './useGameEngine';
import { useSetupHistory } from './useSetupHistory';

afterEach(cleanup);

const AVA = '00000000-0000-4000-8000-000000000001';

function play() {
	const [first] = BUILT_IN;
	if (!first) throw new Error('No programmes');
	const { result } = renderHook(() => {
		const game = useGameEngine(() => stateFromProgramme(first.programme));
		return { game, setup: useSetupHistory(game.state, game.dispatch) };
	});
	const it = () => result.current;
	const award = (points: number) => {
		act(() => {
			it().game.dispatch({ type: 'award', subjects: [{ player: AVA }], points, label: 'points' });
		});
	};
	const renameWidget = (name: string) => {
		act(() => {
			const [w, ...rest] = it().game.state.widgets;
			if (!w) throw new Error('No widgets');
			it().setup.dispatch({
				type: 'edit-programme',
				change: { widgets: [{ ...w, name }, ...rest] },
			});
		});
	};
	return { it, award, renameWidget, programme: first.programme };
}

const score = (state: GameState) => scoreOf(state, { player: AVA });

describe('undoing setup changes in a live game', () => {
	it('is separate from undoing play, both ways', () => {
		const { it: now, award, renameWidget } = play();
		const original = now().game.state.widgets[0]?.name;
		award(5);
		renameWidget('Oops');
		award(3);

		act(() => {
			now().setup.undo();
		});
		expect(now().game.state.widgets[0]?.name).toBe(original);
		expect(score(now().game.state)).toBe(8);

		act(() => {
			now().setup.redo();
		});
		act(() => {
			now().game.dispatch({ type: 'undo' });
		});
		expect(now().game.state.widgets[0]?.name).toBe('Oops');
		expect(score(now().game.state)).toBe(5);
	});

	it('brings back rules, leaving the ones that did not change running', () => {
		const { it: now } = play();
		const rules = now().game.state.script.rules;
		act(() => {
			now().setup.dispatch({ type: 'set-rules', rules: rules.slice(1) });
		});
		expect(now().setup.undoLabel).toBe(`delete rule ${rules[0]?.name ?? ''}`);
		act(() => {
			now().setup.undo();
		});
		expect(now().game.state.script.rules).toEqual(rules);
	});

	it('starts afresh when a programme is loaded', () => {
		const { it: now, renameWidget, programme } = play();
		renameWidget('Oops');
		act(() => {
			now().setup.dispatch({ type: 'load-programme', programme });
		});
		expect(now().setup.undoLabel).toBeNull();
	});
});
