import { PictureIdSchema } from '../../protocol/drawing';
import type { UserId } from '../../protocol/topics';
import { matchesSelector } from '../game/selector';
import { subjectKey, type DataValue, type GameData, type Subject } from '../game/state';
import {
	closure,
	effectiveTags,
	matchesPattern,
	scopeOf,
	TagNameSchema,
	valueOf,
	type TagGraph,
	type TagName,
} from '../game/tags';
import type { Table } from '../game/tables';
import { assertNever } from '../../lib/assertNever';
import type { Expr } from './schema';

/** Something with data that a value can refer to: a player, a tag, a table's row or the game itself. */
export type Ref =
	| { player: UserId }
	| { tag: TagName }
	| { row: { table: string; id: string } }
	/** A drawing. It has no data of its own. */
	| { picture: string }
	| { game: true };

/** What expressions evaluate to. Lists hold any values, including refs. */
export type Value = DataValue | Ref | readonly Value[];

/** The parts of the game expressions can read. */
export interface World {
	tags: TagGraph;
	tagNames: readonly TagName[];
	data: GameData;
	roster: readonly { userId: UserId; name: string }[];
	tables: readonly Table[];
}

export interface EvalEnv {
	world: World;
	eventPlayer: UserId | null;
	eventValue: Value;
	/** `for each` items by name. */
	items: Readonly<Record<string, Value>>;
	/** In [0, 1), from the reducer context. */
	random: () => number;
	/**
	 * How many more expressions may be evaluated. Lists within lists multiply, so
	 * a programme could otherwise hang the host; once it's spent, everything is
	 * nothing.
	 */
	budget: { left: number };
}

/** How a drawing is stored in game data: `picture:pic-3`. */
const PICTURE = 'picture:';

export const EVAL_BUDGET = 200_000;

// ---------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------

export function isList(v: Value): v is readonly Value[] {
	return Array.isArray(v);
}

export function isRef(v: Value): v is Ref {
	return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function asPlayer(v: Value): UserId | null {
	return isRef(v) && 'player' in v ? v.player : null;
}

/** A tag from a tag ref or a valid tag name in text. */
export function asTag(v: Value): TagName | null {
	if (isRef(v) && 'tag' in v) return v.tag;
	if (typeof v === 'string' && TagNameSchema.safeParse(v).success) return v;
	return null;
}

export function asPicture(v: Value): string | null {
	return isRef(v) && 'picture' in v ? v.picture : null;
}

export function asSubject(v: Value): Subject | null {
	if (!isRef(v)) return null;
	if ('player' in v) return { player: v.player };
	if ('tag' in v) return { tag: v.tag };
	if ('row' in v) return { row: v.row };
	if ('picture' in v) return null;
	return 'game';
}

export function toNumber(v: Value): number {
	if (typeof v === 'number') return v;
	if (typeof v === 'boolean') return v ? 1 : 0;
	if (typeof v === 'string') {
		const n = Number(v.trim());
		return v.trim() !== '' && Number.isFinite(n) ? n : 0;
	}
	return 0;
}

export function toBool(v: Value): boolean {
	if (isList(v)) return v.length > 0;
	if (isRef(v)) return true;
	return Boolean(v);
}

export function toList(v: Value): readonly Value[] {
	if (isList(v)) return v;
	return v === null ? [] : [v];
}

export function nameOf(v: Value, world: World): string {
	if (isList(v)) return v.map((x) => nameOf(x, world)).join(', ');
	if (isRef(v)) {
		if ('player' in v) return world.roster.find((p) => p.userId === v.player)?.name ?? 'Someone';
		if ('tag' in v) return valueOf(v.tag);
		if ('row' in v) {
			// A row goes by its first column.
			const table = world.tables.find((t) => t.id === v.row.table);
			const first = table?.columns[0]?.key;
			return first === undefined ? '' : nameOf(getData(world, { row: v.row }, first), world);
		}
		return 'picture' in v ? 'a drawing' : 'the game';
	}
	if (v === null) return '';
	if (typeof v === 'boolean') return v ? 'yes' : 'no';
	return String(v);
}

/**
 * How a value is stored in game data. Refs are stored by their subject key
 * (`player:<id>`, `tag:<name>`), so a player kept in a variable can be read
 * back as a player.
 */
export function toData(v: Value): DataValue {
	if (isList(v)) return null;
	if (isRef(v)) {
		if ('picture' in v) return `${PICTURE}${v.picture}`;
		const subject = asSubject(v);
		return subject === null ? null : subjectKey(subject);
	}
	return v;
}

/** The value stored in game data, with stored refs read back as refs. */
export function fromData(v: DataValue, world: World): Value {
	if (typeof v !== 'string') return v;
	if (v.startsWith('player:')) {
		const id = v.slice('player:'.length);
		if (world.roster.some((p) => p.userId === id)) return { player: id };
	}
	if (v.startsWith(PICTURE)) {
		const picture = v.slice(PICTURE.length);
		if (PictureIdSchema.safeParse(picture).success) return { picture };
	}
	if (v.startsWith('row:')) {
		const [, table, id] = v.split(':');
		if (table && id && findRow(world, table, id)) return { row: { table, id } };
	}
	if (v.startsWith('tag:')) {
		const tag = v.slice('tag:'.length);
		if (TagNameSchema.safeParse(tag).success) return { tag };
	}
	return v;
}

export function equals(a: Value, b: Value): boolean {
	if (isList(a) || isList(b)) {
		const la = toList(a);
		const lb = toList(b);
		return la.length === lb.length && la.every((x, i) => equals(x, lb[i] ?? null));
	}
	if (isRef(a) || isRef(b)) {
		const pa = asPicture(a);
		if (pa !== null || asPicture(b) !== null) return pa === asPicture(b);
		const sa = isRef(a) ? asSubject(a) : null;
		const sb = isRef(b) ? asSubject(b) : null;
		return sa !== null && sb !== null && subjectKey(sa) === subjectKey(sb);
	}
	if (typeof a === 'number' || typeof b === 'number') {
		if (a === null || b === null) return false;
		return toNumber(a) === toNumber(b);
	}
	return a === b;
}

// ---------------------------------------------------------------------------
// The world, as expressions see it
// ---------------------------------------------------------------------------

export function getData(world: World, subject: Subject, key: string): Value {
	const entries = world.data[subjectKey(subject)];
	if (entries && key in entries) return fromData(entries[key] ?? null, world);
	if (subject !== 'game' && 'row' in subject) {
		return findRow(world, subject.row.table, subject.row.id)?.cells[key] ?? null;
	}
	return null;
}

function findRow(world: World, table: string, id: string) {
	return world.tables.find((t) => t.id === table)?.rows.find((r) => r.id === id);
}

/** Every tag the game knows about. */
export function allTags(world: World): TagName[] {
	const all = new Set<TagName>(world.tagNames);
	for (const list of Object.values(world.tags.players)) for (const t of list) all.add(t);
	for (const [holder, list] of Object.entries(world.tags.tags)) {
		all.add(holder);
		for (const t of list) all.add(t);
	}
	return [...all];
}

/** The tags a subject carries: a player's effective tags, or the tags on a tag. */
function carried(world: World, subject: Ref): Set<TagName> {
	if ('player' in subject) return effectiveTags(world.tags, subject.player);
	if ('tag' in subject) {
		const out = closure(world.tags, [subject.tag]);
		out.delete(subject.tag);
		return out;
	}
	return new Set();
}

export function playersMatching(world: World, selector: string): UserId[] {
	const all = world.roster.map((p) => p.userId);
	if (selector.trim() === '') return all;
	return all.filter((id) =>
		matchesSelector(selector, { tags: effectiveTags(world.tags, id), playerId: id }),
	);
}

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

/** An answer reduced to what matters: "The  Beatles!" and "beatles" are the same. */
function normaliseAnswer(text: string): string {
	const words = text
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/&/g, ' and ')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
	return words.replace(/^(the|a|an) (?=.)/, '');
}

/** `accepted` may list alternatives: "UK | United Kingdom". */
export function isAnswer(given: string, accepted: string): boolean {
	const got = normaliseAnswer(given);
	return got !== '' && accepted.split('|').some((a) => normaliseAnswer(a) === got);
}

function byKey(world: World, items: readonly Value[], key: string, lowest: boolean): Value[] {
	const score = (v: Value) => {
		const subject = asSubject(v);
		return subject === null ? 0 : toNumber(getData(world, subject, key));
	};
	return [...items].sort((a, b) => (lowest ? score(a) - score(b) : score(b) - score(a)));
}

export function evaluate(expr: Expr, env: EvalEnv): Value {
	if (env.budget.left-- <= 0) return null;
	const { world } = env;
	const ev = (e: Expr) => evaluate(e, env);
	switch (expr.op) {
		case 'number':
		case 'text':
		case 'bool':
			return expr.value;
		case 'nothing':
			return null;
		case 'event-player':
			return env.eventPlayer === null ? null : { player: env.eventPlayer };
		case 'event-value':
			return env.eventValue;
		case 'item':
			return env.items[expr.name] ?? null;
		case 'game':
			return { game: true };
		case 'tag': {
			const tag = asTag(ev(expr.name));
			return tag === null ? null : { tag };
		}
		case 'get': {
			const subject = asSubject(ev(expr.of));
			return subject === null ? null : getData(world, subject, expr.key);
		}
		case 'math': {
			const a = toNumber(ev(expr.a));
			const b = toNumber(ev(expr.b));
			const fn = expr.fn;
			switch (fn) {
				case '+':
					return a + b;
				case '-':
					return a - b;
				case '*':
					return a * b;
				case '/':
					return b === 0 ? 0 : a / b;
				case '%':
					return b === 0 ? 0 : a % b;
				case 'min':
					return Math.min(a, b);
				case 'max':
					return Math.max(a, b);
				default:
					return assertNever(fn);
			}
		}
		case 'compare': {
			const a = ev(expr.a);
			const b = ev(expr.b);
			const fn = expr.fn;
			switch (fn) {
				case '==':
					return equals(a, b);
				case '!=':
					return !equals(a, b);
				case '<':
					return toNumber(a) < toNumber(b);
				case '<=':
					return toNumber(a) <= toNumber(b);
				case '>':
					return toNumber(a) > toNumber(b);
				case '>=':
					return toNumber(a) >= toNumber(b);
				default:
					return assertNever(fn);
			}
		}
		case 'and':
			return expr.of.every((e) => toBool(ev(e)));
		case 'or':
			return expr.of.some((e) => toBool(ev(e)));
		case 'not':
			return !toBool(ev(expr.of));
		case 'has-tag': {
			const subject = ev(expr.of);
			const tag = asTag(ev(expr.tag));
			return tag !== null && isRef(subject) && carried(world, subject).has(tag);
		}
		case 'matches': {
			const id = asPlayer(ev(expr.of));
			return (
				id !== null &&
				matchesSelector(expr.selector, { tags: effectiveTags(world.tags, id), playerId: id })
			);
		}
		case 'players':
			return playersMatching(world, expr.selector).map((player) => ({ player }));
		case 'tags':
			return allTags(world)
				.filter((t) => matchesPattern(t, expr.pattern))
				.map((tag) => ({ tag }));
		case 'members': {
			const tag = asTag(ev(expr.of));
			if (tag === null) return [];
			return world.roster
				.filter((p) => effectiveTags(world.tags, p.userId).has(tag))
				.map((p) => ({ player: p.userId }));
		}
		case 'tag-in': {
			const id = asPlayer(ev(expr.of));
			if (id === null) return null;
			// Prefer a tag put on the player directly over one that came through another.
			const direct = (world.tags.players[id] ?? []).find((t) => scopeOf(t) === expr.scope);
			const any = [...effectiveTags(world.tags, id)].find((t) => scopeOf(t) === expr.scope);
			const tag = direct ?? any;
			return tag === undefined ? null : { tag };
		}
		case 'count':
			return toList(ev(expr.of)).length;
		case 'sum':
			return toList(ev(expr.of)).reduce<number>((total, item) => {
				const subject = asSubject(item);
				return total + (subject ? toNumber(getData(world, subject, expr.key)) : 0);
			}, 0);
		case 'top': {
			let best: Value = null;
			let bestScore = 0;
			for (const item of toList(ev(expr.of))) {
				const subject = asSubject(item);
				if (subject === null) continue;
				const score = toNumber(getData(world, subject, expr.key));
				if (best === null || (expr.lowest ? score < bestScore : score > bestScore)) {
					best = item;
					bestScore = score;
				}
			}
			return best;
		}
		case 'rows':
			return (world.tables.find((t) => t.id === expr.table)?.rows ?? []).map((r) => ({
				row: { table: expr.table, id: r.id },
			}));
		case 'filter':
			return toList(ev(expr.of)).filter((item) =>
				toBool(evaluate(expr.where, { ...env, items: { ...env.items, [expr.as]: item } })),
			);
		case 'sort':
			return byKey(world, toList(ev(expr.of)), expr.key, expr.lowest);
		case 'distinct': {
			const out: Value[] = [];
			for (const item of toList(ev(expr.of))) {
				const subject = asSubject(item);
				const value = subject === null ? null : getData(world, subject, expr.key);
				if (value !== null && !out.some((v) => equals(v, value))) out.push(value);
			}
			return out;
		}
		case 'item-at':
			return toList(ev(expr.of))[Math.round(toNumber(ev(expr.index))) - 1] ?? null;
		case 'either':
			return toBool(ev(expr.cond)) ? ev(expr.then) : ev(expr.else);
		case 'is-answer':
			return isAnswer(nameOf(ev(expr.given), world), nameOf(ev(expr.accepted), world));
		case 'random-item': {
			const list = toList(ev(expr.of));
			if (list.length === 0) return null;
			return list[Math.min(list.length - 1, Math.floor(env.random() * list.length))] ?? null;
		}
		case 'random-number': {
			const lo = Math.ceil(Math.min(toNumber(ev(expr.min)), toNumber(ev(expr.max))));
			const hi = Math.floor(Math.max(toNumber(ev(expr.min)), toNumber(ev(expr.max))));
			if (hi < lo) return lo;
			return lo + Math.min(hi - lo, Math.floor(env.random() * (hi - lo + 1)));
		}
		case 'name':
			return nameOf(ev(expr.of), world);
		case 'join':
			return expr.of.map((e) => nameOf(ev(e), world)).join('');
		default:
			return assertNever(expr);
	}
}
