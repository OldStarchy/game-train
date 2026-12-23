import { useEffect, useRef, useState } from 'react';
import { reduceGame, type GameAction, type GameState } from '../../engine/game';
import { monotonicNow } from '../../lib/clock';

/**
 * Runs the game engine on this device: a stable `dispatch` that applies
 * actions with the host clock and randomness, and wakes the engine when it
 * asked to be woken (buzzer judging, waiting rules).
 */
export function useGameEngine(initial: () => GameState) {
	const [state, setState] = useState<GameState>(initial);
	const stateRef = useRef(state);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

	// Stable; the wake-up timer re-enters it.
	const [dispatch] = useState(() => {
		const run = (action: GameAction) => {
			const result = reduceGame(stateRef.current, action, {
				now: monotonicNow(),
				random: Math.random,
			});
			stateRef.current = result.state;
			setState(result.state);
			if (result.wakeAt !== undefined) {
				clearTimeout(timer.current);
				timer.current = setTimeout(
					() => {
						run({ type: 'tick' });
					},
					Math.max(0, result.wakeAt - monotonicNow()) + 5,
				);
			}
		};
		return run;
	});

	useEffect(
		() => () => {
			clearTimeout(timer.current);
		},
		[],
	);

	return { state, dispatch };
}
