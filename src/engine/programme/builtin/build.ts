import type { Table } from '../../game/tables';
import type { Action, Expr, Rule, RuleEvent } from '../../script/schema';
import type { Element } from '../../widget/schema';

/** Shorthand for writing the built-in programmes' rules and widgets. */

export const t = (value: string): Expr => ({ op: 'text', value });
export const n = (value: number): Expr => ({ op: 'number', value });
export const yes: Expr = { op: 'bool', value: true };
export const no: Expr = { op: 'bool', value: false };
export const nothing: Expr = { op: 'nothing' };
export const me: Expr = { op: 'event-player' };
export const given: Expr = { op: 'event-value' };
export const everyone: Expr = { op: 'players', selector: '' };
export const game: Expr = { op: 'game' };
export const item = (name: string): Expr => ({ op: 'item', name });
export const get = (of: Expr, key: string): Expr => ({ op: 'get', of, key });
/** The game's own data. */
export const g = (key: string): Expr => get(game, key);
export const rows = (table: string): Expr => ({ op: 'rows', table });
export const count = (of: Expr): Expr => ({ op: 'count', of });
export const name = (of: Expr): Expr => ({ op: 'name', of });
export const join = (...of: Expr[]): Expr => ({ op: 'join', of });
export const not = (of: Expr): Expr => ({ op: 'not', of });
export const and = (...of: Expr[]): Expr => ({ op: 'and', of });
export const eq = (a: Expr, b: Expr): Expr => ({ op: 'compare', fn: '==', a, b });
export const ne = (a: Expr, b: Expr): Expr => ({ op: 'compare', fn: '!=', a, b });
export const lt = (a: Expr, b: Expr): Expr => ({ op: 'compare', fn: '<', a, b });
export const lte = (a: Expr, b: Expr): Expr => ({ op: 'compare', fn: '<=', a, b });
export const gt = (a: Expr, b: Expr): Expr => ({ op: 'compare', fn: '>', a, b });
export const plus = (a: Expr, b: Expr): Expr => ({ op: 'math', fn: '+', a, b });
export const minus = (a: Expr, b: Expr): Expr => ({ op: 'math', fn: '-', a, b });
export const either = (cond: Expr, then: Expr, other: Expr): Expr => ({
	op: 'either',
	cond,
	then,
	else: other,
});
export const where = (of: Expr, as: string, cond: Expr): Expr => ({
	op: 'filter',
	of,
	as,
	where: cond,
});
export const known = (e: Expr): Expr => ne(e, nothing);

const teams: Expr = { op: 'tags', pattern: 'team::*' };
/** Whose score a player adds to: their team's if they're in one, else their own. */
export const side = (player: Expr): Expr => {
	const team: Expr = { op: 'tag-in', of: player, scope: 'team' };
	return either(known(team), team, player);
};
/** Everyone with a score: the teams if there are any, else the players. */
const sides = either(gt(count(teams), n(0)), teams, everyone);

export const set = (of: Expr, key: string, value: Expr): Action => ({ do: 'set', of, key, value });
export const setGame = (key: string, value: Expr): Action => set(game, key, value);
export const add = (of: Expr, key: string, amount: Expr): Action => ({
	do: 'add',
	of,
	key,
	amount,
});
export const when = (cond: Expr, then: Action[], other: Action[] = []): Action => ({
	do: 'if',
	cond,
	then,
	else: other,
});
export const forEach = (of: Expr, as: string, body: Action[]): Action => ({
	do: 'for-each',
	in: of,
	as,
	body,
});
export const clear: Action = { do: 'clear-screens' };
export const lock: Action = { do: 'lock-answers' };
/** A line for the recap. */
export const record = (
	content: Expr,
	options: { heading?: boolean; picture?: Expr } = {},
): Action => ({
	do: 'record',
	text: content,
	picture: options.picture ?? null,
	style: options.heading ? 'heading' : 'note',
	secret: false,
});

export const rule = (
	id: string,
	ruleName: string,
	event: RuleEvent,
	actions: Action[],
	conditions: Expr[] = [],
): Rule => ({ id, name: ruleName, enabled: true, event, conditions, actions });
export const onControl = (control: string): RuleEvent => ({ on: 'control', name: control });

type Colour = Extract<Element, { el: 'button' }>['color'];
type TextElement = Extract<Element, { el: 'text' }>;

export const text = (
	content: Expr,
	size: TextElement['size'] = 'normal',
	color: TextElement['color'] = null,
): Element => ({ el: 'text', text: content, size, color });
export const button = (
	control: string,
	label: Expr,
	options: { value?: Expr; disabled?: Expr; color?: Colour } = {},
): Element => ({
	el: 'button',
	name: control,
	label,
	value: options.value ?? null,
	disabled: options.disabled ?? null,
	color: options.color ?? null,
});
export const row = (...children: Element[]): Element => ({
	el: 'stack',
	dir: 'row',
	color: null,
	children,
});
export const box = (color: Colour, ...children: Element[]): Element => ({
	el: 'stack',
	dir: 'column',
	color,
	children,
});
export const each = (of: Expr, as: string, ...children: Element[]): Element => ({
	el: 'each',
	in: of,
	as,
	children,
});
export const show = (cond: Expr, children: Element[], otherwise: Element[] = []): Element => ({
	el: 'when',
	cond,
	children,
	otherwise,
});

/** The scores, highest first, side by side. */
export const scoreboard: Element = row(
	each(
		{ op: 'sort', of: sides, key: 'score', lowest: false },
		'side',
		box(
			null,
			text(name(item('side')), 'normal', 'muted'),
			text(join(plus(get(item('side'), 'score'), n(0))), 'large'),
		),
	),
);

/** Back to nil, for a new game with the same people. */
export const resetScores: Action[] = [
	forEach(everyone, 'player', [set(item('player'), 'score', n(0))]),
	forEach(teams, 'team', [set(item('team'), 'score', n(0))]),
];

/** A table from column keys and rows of values. */
export function table(
	id: string,
	title: string,
	columns: readonly (readonly [key: string, label: string])[],
	content: readonly (readonly (string | number | null)[])[],
): Table {
	return {
		id,
		name: title,
		columns: columns.map(([key, label]) => ({ key, label })),
		rows: content.map((values, i) => ({
			id: `r${String(i + 1)}`,
			cells: Object.fromEntries(columns.map(([key], c) => [key, values[c] ?? null])),
		})),
	};
}
