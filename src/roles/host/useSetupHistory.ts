import { useCallback, useRef, useState } from 'react';
import type { GameAction, GameState } from '../../engine/game';
import {
	edit,
	redo,
	setupAfter,
	setupOf,
	startEditing,
	undo,
	type Editing,
	type Setup,
} from '../../engine/programme';
import { monotonicNow } from '../../lib/clock';

/**
 * Undo and redo for a running game's setup (widgets, rules, content…), apart
 * from undo in play. Give the setup panels this `dispatch`. The steps last as
 * long as the page is open.
 */
export function useSetupHistory(state: GameState, dispatch: (action: GameAction) => void) {
	const [history, setHistory] = useState<Editing<Setup>>(() => startEditing(setupOf(state)));
	// Several actions can arrive before a render.
	const latest = useRef(history);
	const update = useCallback((next: Editing<Setup>) => {
		latest.current = next;
		setHistory(next);
	}, []);

	const go = (step: (e: Editing<Setup>) => Editing<Setup>) => {
		const next = step(latest.current);
		if (next === latest.current) return;
		dispatch({ type: 'edit-programme', change: next.present });
		update(next);
	};

	return {
		dispatch: useCallback(
			(action: GameAction) => {
				dispatch(action);
				if (action.type === 'load-programme') {
					// Loading replaces tags and data too, so there's no going back to before it.
					update(startEditing(setupOf(action.programme)));
					return;
				}
				const next = setupAfter(latest.current.present, action);
				if (next) update(edit(latest.current, next, monotonicNow()));
			},
			[dispatch, update],
		),
		undoLabel: history.past.at(-1)?.label ?? null,
		redoLabel: history.future.at(-1)?.label ?? null,
		undo: () => {
			go(undo);
		},
		redo: () => {
			go(redo);
		},
	};
}
