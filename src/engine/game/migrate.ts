import { initialManualState, type ManualState } from '../segments/manual';
import { initialGameState, subjectKey, type GameState } from './state';

/** Saved-state formats. v1 was manual mode alone, with scores inside it. */
export const SAVED_GAME_VERSION = 2;

interface ManualStateV1 extends ManualState {
	scores?: Record<string, number>;
	undo?: unknown;
}

/**
 * Bring a saved game up to date, or null if it's unrecognisable. v1 scores
 * become `score` entries in game data; v1's undo stack is dropped (its
 * entries refer to a shape that no longer exists).
 */
export function migrateSavedGame(saved: { v?: unknown; state?: unknown }): GameState | null {
	// Saved by this host device itself, so a shape check is enough.
	if (
		saved.v === SAVED_GAME_VERSION &&
		typeof saved.state === 'object' &&
		saved.state !== null &&
		'manual' in saved.state &&
		'tags' in saved.state
	) {
		return saved.state as GameState;
	}
	if (saved.v === 1 && typeof saved.state === 'object' && saved.state !== null) {
		const old = saved.state as ManualStateV1;
		const data: Record<string, Record<string, number>> = {};
		for (const [userId, score] of Object.entries(old.scores ?? {})) {
			data[subjectKey({ player: userId })] = { score };
		}
		const manual: ManualState = {
			...initialManualState(old.settings),
			nextPromptId: old.nextPromptId,
			prompt: old.prompt,
		};
		return { ...initialGameState(), manual, data };
	}
	return null;
}
