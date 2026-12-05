import { initialManualState, type ManualState, type Prompt } from '../segments/manual';
import { initialGameState, subjectKey, type GameState } from './state';

/**
 * Saved-state formats:
 * - v1: manual mode alone, with scores and undo inside it.
 * - v2: game-level state; manual mode had a single `prompt`.
 * - v3: manual mode has several live `prompts` and a staged scene; admin
 *   widgets.
 */
export const SAVED_GAME_VERSION = 3;

interface ManualStateV2 {
	settings: ManualState['settings'];
	nextPromptId: number;
	prompt: Prompt | null;
}

interface ManualStateV1 extends ManualStateV2 {
	scores?: Record<string, number>;
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

function manualFromV2(old: ManualStateV2): ManualState {
	return {
		...initialManualState(old.settings),
		nextPromptId: old.nextPromptId,
		prompts: old.prompt ? [old.prompt] : [],
	};
}

/**
 * Bring a saved game up to date, or null if it's unrecognisable. Older undo
 * stacks are dropped: their entries refer to shapes that no longer exist.
 * v1 scores become `score` entries in game data.
 */
export function migrateSavedGame(saved: { v?: unknown; state?: unknown }): GameState | null {
	const { v, state } = saved;
	// Saved by this host device itself, so a shape check is enough.
	if (!isObject(state)) return null;
	if (v === SAVED_GAME_VERSION && isObject(state.manual) && 'tags' in state) {
		return state as unknown as GameState;
	}
	if (v === 2 && isObject(state.manual) && 'tags' in state) {
		const old = state as unknown as Omit<GameState, 'manual' | 'admin'> & {
			manual: ManualStateV2;
		};
		return {
			...old,
			manual: manualFromV2(old.manual),
			admin: initialGameState().admin,
			undo: [],
		};
	}
	if (v === 1) {
		const old = state as unknown as ManualStateV1;
		const data: Record<string, Record<string, number>> = {};
		for (const [userId, score] of Object.entries(old.scores ?? {})) {
			data[subjectKey({ player: userId })] = { score };
		}
		return { ...initialGameState(), manual: manualFromV2(old), data };
	}
	return null;
}
