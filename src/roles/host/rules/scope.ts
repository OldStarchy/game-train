import type { GameState } from '../../../engine/game';
import type { Rule } from '../../../engine/script';
import type { Scope } from './ExprEditor';

/** The names that expressions can refer to in this game, for the editors to suggest. */
export function scopeFor(state: GameState, rules: readonly Rule[] = state.script.rules): Scope {
	return {
		me: 'player',
		items: [],
		rules: rules.map((r) => ({ id: r.id, name: r.name })),
		tables: state.tables.map((t) => ({ id: t.id, name: t.name })),
		widgets: state.widgets.map((w) => ({ id: w.id, name: w.name })),
		keys: [
			...new Set([
				'score',
				...state.settings.map((s) => s.key),
				...Object.values(state.data).flatMap((entries) => Object.keys(entries)),
				...state.tables.flatMap((t) => t.columns.map((c) => c.key)),
			]),
		],
		tags: [
			...new Set([
				...state.tagNames,
				...state.tagNames.flatMap((t) =>
					t.includes('::') ? [`${t.split('::')[0] ?? ''}::*`] : [],
				),
			]),
		],
	};
}
