import { initialManualState, type ManualState, type Prompt } from '../segments/manual';
import { initialGameState, subjectKey, type GameState } from './state';

/**
 * Saved-state formats:
 * - v1: manual mode alone, with scores and undo inside it.
 * - v2: game-level state; manual mode had a single `prompt`.
 * - v3: manual mode has several live `prompts` and a staged scene; admin
 *   widgets.
 * - v4: the engine's own roster, and rules (scripts).
 * - v5: tables, custom widgets, shared screens, settings and guides.
 * - v6: drawings and history.
 */
export const SAVED_GAME_VERSION = 6;

type GameStateV5 = Omit<GameState, 'pictures' | 'nextPicture' | 'history' | 'recording'>;
type GameStateV4 = Omit<GameStateV5, 'tables' | 'widgets' | 'screen' | 'settings' | 'guide'>;
type GameStateV3 = Omit<GameStateV4, 'roster' | 'script'>;

function fromV5(old: GameStateV5): GameState {
	const { pictures, nextPicture, history, recording } = initialGameState();
	return { ...old, pictures, nextPicture, history, recording };
}

function fromV4(old: GameStateV4): GameState {
	const { tables, widgets, screen, settings, guide } = initialGameState();
	return fromV5({ ...old, tables, widgets, screen, settings, guide });
}

function fromV3(old: GameStateV3): GameState {
	const { roster, script } = initialGameState();
	return fromV4({ ...old, roster, script });
}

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
	if (v === SAVED_GAME_VERSION && isObject(state.manual) && isObject(state.script)) {
		return state as unknown as GameState;
	}
	if (v === 5 && isObject(state.manual) && isObject(state.script)) {
		return fromV5(state as unknown as GameStateV5);
	}
	if (v === 4 && isObject(state.manual) && isObject(state.script)) {
		return fromV4(state as unknown as GameStateV4);
	}
	if (v === 3 && isObject(state.manual) && 'tags' in state) {
		return fromV3(state as unknown as GameStateV3);
	}
	if (v === 2 && isObject(state.manual) && 'tags' in state) {
		const old = state as unknown as Omit<GameStateV3, 'manual' | 'admin'> & {
			manual: ManualStateV2;
		};
		return fromV3({
			...old,
			manual: manualFromV2(old.manual),
			admin: initialGameState().admin,
			undo: [],
		});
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
