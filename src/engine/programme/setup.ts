import type { GameAction } from '../game/play';
import type { GameState } from '../game/state';
import type { Programme } from './schema';

/**
 * The parts of a running game that are made, not played: what the host edits
 * in the setup panels. Play never changes them and they hold no play, so they
 * can go back and forward without touching scores, answers or screens.
 */
export type Setup = Pick<
	Programme,
	| 'layout'
	| 'admin'
	| 'rules'
	| 'tables'
	| 'widgets'
	| 'screen'
	| 'settings'
	| 'guide'
	| 'recording'
>;

export function setupOf(from: GameState | Programme): Setup {
	const { layout, admin, tables, widgets, screen, settings, guide, recording } = from;
	const rules = 'script' in from ? from.script.rules : from.rules;
	return {
		layout: [...layout],
		admin: [...admin],
		rules: [...rules],
		tables: [...tables],
		widgets: [...widgets],
		screen,
		settings: [...settings],
		guide,
		recording: [...recording],
	};
}

/** The setup once an action has been applied, or null if that kind of action leaves it alone. */
export function setupAfter(setup: Setup, action: GameAction): Setup | null {
	if (action.type === 'edit-programme') return { ...setup, ...action.change } as Setup;
	if (action.type === 'set-rules') return { ...setup, rules: [...action.rules] };
	return null;
}
