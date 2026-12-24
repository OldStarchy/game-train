import { MAX_BLOCK_ROWS, type InfoBlock } from '../../protocol/messages';
import type { UserId } from '../../protocol/topics';
import { matchesSelector } from './selector';
import type { DataValue, GameState } from './state';
import { fromData, nameOf } from '../script/evaluate';
import { subjectKey } from './state';
import {
	canSeeHolding,
	canSeeTag,
	closure,
	effectiveTags,
	matchesPattern,
	scopeOf,
	valueOf,
	type TagName,
	type TagPattern,
	type Viewer,
} from './tags';

/**
 * Queries for info widgets (docs/design.md, "Info widgets and queries").
 * Data, not a language: produced by the host UI, wizards or the assistant.
 *
 *   from      players | tags | viewer-tags (the viewer's own visible tags)
 *   matching  for tag sources: keep tags whose name matches a pattern
 *   with      keep subjects holding tags that match a selector (a player's
 *             tags; for a tag row, the tags on it)
 *   select    columns: built-ins (players: name, id; tags: name, scope,
 *             value) or game-data keys
 *   defaults  values for columns a row has no entry for
 */
export interface Query {
	from: 'players' | 'tags' | 'viewer-tags';
	matching?: TagPattern;
	with?: string;
	select: readonly string[];
	/** Values for columns a row has no entry for (a team that hasn't scored yet has 0). */
	defaults?: Readonly<Record<string, DataValue>>;
	orderBy?: readonly { key: string; dir: 'asc' | 'desc' }[];
	limit?: number;
}

export interface InfoWidget {
	id: string;
	title?: string;
	/** Fill `{column}` from the first row, e.g. "You're on team {value}". */
	template?: string;
	/** Headings for the selected columns, in order ("Team", "Points"). */
	headings?: readonly string[];
	/** Rows shown before "show all" (default 5). The viewer's own row is added if it's further down. */
	preview?: number;
	/** Rows per page once expanded (default 10). */
	pageSize?: number;
	query: Query;
}

export const DEFAULT_PREVIEW = 5;
export const DEFAULT_PAGE_SIZE = 10;

export interface QueryContext {
	game: GameState;
	/** Players in the room, with display names. */
	players: readonly { userId: UserId; name: string }[];
}

type Row = Record<string, DataValue>;

/** A result row, and whether it's the viewer's own (their player, or a tag they hold). */
interface ResultRow {
	row: Row;
	own: boolean;
}

/** Evaluate a query as `viewer` sees the game. */
export function runQuery(query: Query, viewer: Viewer, ctx: QueryContext): Row[] {
	return evaluate(query, viewer, ctx).map((r) => r.row);
}

function evaluate(query: Query, viewer: Viewer, ctx: QueryContext): ResultRow[] {
	const { game } = ctx;
	const viewerTags =
		viewer.kind === 'player' ? effectiveTags(game.tags, viewer.id) : new Set<TagName>();
	const hideKey = (key: string) => viewer.kind !== 'host' && game.privateKeys.includes(key);

	const dataOf = (key: string) => game.data[key] ?? {};
	// Rules store players and tags by key (`player:<id>`); show them by name.
	const shown = (v: DataValue): DataValue => {
		if (typeof v !== 'string') return v;
		if (v.startsWith('player:')) {
			const id = v.slice('player:'.length);
			return ctx.players.find((p) => p.userId === id)?.name ?? v;
		}
		if (v.startsWith('row:') || v.startsWith('picture:')) return nameOf(fromData(v, game), game);
		return v.startsWith('tag:') ? valueOf(v.slice('tag:'.length)) : v;
	};
	const withData = (base: Row, subject: string): Row => {
		const row: Row = { ...base };
		for (const [k, v] of Object.entries(dataOf(subject)))
			if (!hideKey(k) && !(k in row)) row[k] = shown(v);
		return row;
	};

	/** The tags of `player` that the viewer may know about. */
	const visibleTagsOf = (player: UserId) => {
		const out = new Set<TagName>();
		for (const t of effectiveTags(game.tags, player)) {
			if (canSeeHolding(game.tagDefs, viewer, viewerTags, player, t)) out.add(t);
		}
		return out;
	};
	const tagRow = (t: TagName): Row =>
		withData({ name: t, scope: scopeOf(t), value: valueOf(t) }, subjectKey({ tag: t }));
	const tagPasses = (t: TagName) =>
		(query.matching === undefined || matchesPattern(t, query.matching)) &&
		(query.with === undefined ||
			matchesSelector(query.with, {
				// A tag row's tags: itself and, as the viewer may know, the tags on it.
				tags: new Set([
					t,
					...[...closure(game.tags, [t])].filter((x) =>
						canSeeTag(game.tagDefs, viewer, viewerTags, x),
					),
				]),
			}));

	const ownTag = (t: TagName) =>
		viewer.kind === 'player' &&
		viewerTags.has(t) &&
		canSeeHolding(game.tagDefs, viewer, viewerTags, viewer.id, t);

	let rows: ResultRow[];
	switch (query.from) {
		case 'players':
			rows = ctx.players
				.filter(
					(p) =>
						query.with === undefined ||
						matchesSelector(query.with, { tags: visibleTagsOf(p.userId), playerId: p.userId }),
				)
				.map((p) => ({
					row: withData({ name: p.name, id: p.userId }, subjectKey({ player: p.userId })),
					own: viewer.kind === 'player' && viewer.id === p.userId,
				}));
			break;
		case 'tags': {
			const all = new Set<TagName>(game.tagNames);
			for (const list of Object.values(game.tags.players)) for (const t of list) all.add(t);
			rows = [...all]
				.filter((t) => canSeeTag(game.tagDefs, viewer, viewerTags, t) && tagPasses(t))
				.map((t) => ({ row: tagRow(t), own: ownTag(t) }));
			break;
		}
		case 'viewer-tags': {
			if (viewer.kind !== 'player') {
				rows = [];
				break;
			}
			rows = [...visibleTagsOf(viewer.id)]
				.filter(tagPasses)
				.map((t) => ({ row: tagRow(t), own: false }));
			break;
		}
	}

	if (query.defaults) {
		const defaults = query.defaults;
		rows = rows.map((r) => {
			const row = { ...r.row };
			for (const [k, v] of Object.entries(defaults)) row[k] ??= v;
			return { ...r, row };
		});
	}

	for (const { key, dir } of [...(query.orderBy ?? [])].reverse()) {
		rows = [...rows].sort((a, b) => compare(a.row[key] ?? null, b.row[key] ?? null, dir));
	}
	return rows.slice(0, query.limit).map((r) => {
		const row: Row = {};
		for (const col of query.select) row[col] = r.row[col] ?? null;
		return { row, own: r.own };
	});
}

/** Nulls last in either direction; numbers numerically; everything else as text. */
function compare(a: DataValue, b: DataValue, dir: 'asc' | 'desc'): number {
	if (a === b) return 0;
	if (a === null) return 1;
	if (b === null) return -1;
	const order =
		typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b));
	return dir === 'desc' ? -order : order;
}

const clampRows = (n: number | undefined, fallback: number) =>
	Math.max(1, Math.min(MAX_BLOCK_ROWS, Math.floor(n ?? fallback)));

/**
 * An info widget's block for one viewer, or null if it has nothing to show.
 * `page` is the page the viewer asked for, or null for the preview.
 */
export function infoBlockFor(
	widget: InfoWidget,
	viewer: Viewer,
	ctx: QueryContext,
	page: number | null = null,
): InfoBlock | null {
	const result = evaluate(widget.query, viewer, ctx);
	if (result.length === 0) return null;
	const columns = [...widget.query.select];
	const cells = (r: ResultRow) => columns.map((c) => cell(r.row[c] ?? null));
	const total = result.length;
	const base = {
		kind: 'info' as const,
		id: widget.id,
		...(widget.title !== undefined && { title: widget.title }),
		...(widget.template !== undefined && { template: widget.template }),
		columns,
		...(widget.headings && { headings: widget.headings.slice(0, columns.length) }),
		total,
	};
	// A template shows one line, from the first row.
	if (widget.template !== undefined) {
		return { ...base, rows: result.slice(0, 1).map(cells), offset: 0 };
	}

	const preview = clampRows(widget.preview, DEFAULT_PREVIEW);
	const pageSize = clampRows(widget.pageSize, DEFAULT_PAGE_SIZE);
	const paging = page !== null && total > preview;
	const current = paging ? Math.min(page, Math.ceil(total / pageSize) - 1) : 0;
	const offset = current * pageSize;
	const window = paging ? result.slice(offset, offset + pageSize) : result.slice(0, preview);
	const ownIndex = result.findIndex((r) => r.own);
	const own = result[ownIndex];
	const orderKeys = (widget.query.orderBy ?? []).map((o) => o.key);
	const ranked = orderKeys.length > 0;
	// Competition ranking: rows equal on every order key share a rank (1, 1, 3).
	const ranks: number[] = [];
	result.forEach((r, i) => {
		const prev = result[i - 1];
		const tied = prev !== undefined && orderKeys.every((k) => prev.row[k] === r.row[k]);
		ranks.push(tied ? (ranks[i - 1] ?? i + 1) : i + 1);
	});

	return {
		...base,
		rows: window.map(cells),
		offset,
		...(paging && { pageSize }),
		...(ranked && { ranked: true, ranks: ranks.slice(offset, offset + window.length) }),
		...(own && {
			own: {
				index: ownIndex,
				...(ranked && { rank: ranks[ownIndex] ?? ownIndex + 1 }),
				cells: cells(own),
			},
		}),
	};
}

function cell(v: DataValue): DataValue {
	return typeof v === 'string' ? v.slice(0, 200) : v;
}
