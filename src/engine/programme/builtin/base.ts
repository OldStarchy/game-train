import { initialGameState } from '../../game/state';
import { programmeFromState } from '../convert';
import type { Programme } from '../schema';

/** A programme with everything at its default except what's given. */
export function builtin(
	parts: Pick<Programme, 'name' | 'description'> & Partial<Programme>,
): Programme {
	return {
		...programmeFromState(initialGameState(), parts),
		...parts,
	};
}
