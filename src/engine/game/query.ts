import type { InfoBlock } from '../../protocol/messages';
import type { UserId } from '../../protocol/topics';
import { matchesSelector } from './selector';
import type { DataValue, GameState } from './state';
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
	query: Query;
}

export interface QueryContext {
	game: GameState;
	/** Players in the room, with display names. */
	players: readonly { userId: UserId; name: string }[];
}

type Row = Record<string, DataValue>;

const MAX_ROWS = 40;

/** Evaluate a query as `viewer` sees the game. */
export function runQuery(query: Query, viewer: Viewer, ctx: QueryContext): Row[] {
	const { game } = ctx;
	const viewerTags =
		viewer.kind === 'player' ? effectiveTags(game.tags, viewer.id) : new Set<TagName>();
	const hideKey = (key: string) => viewer.kind !== 'host' && game.privateKeys.includes(key);

	const dataOf = (key: string) => game.data[key] ?? {};
	const withData = (base: Row, subject: string): Row => {
		const row: Row = { ...base };
		for (const [k, v] of Object.entries(dataOf(subject)))
			if (!hideKey(k) && !(k in row)) row[k] = v;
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

	let rows: Row[];
	switch (query.from) {
		case 'players':
			rows = ctx.players
				.filter(
					(p) =>
						query.with === undefined ||
						matchesSelector(query.with, { tags: visibleTagsOf(p.userId), playerId: p.userId }),
				)
				.map((p) => withData({ name: p.name, id: p.userId }, subjectKey({ player: p.userId })));
			break;
		case 'tags': {
			const all = new Set<TagName>(game.tagNames);
			for (const list of Object.values(game.tags.players)) for (const t of list) all.add(t);
			rows = [...all]
				.filter((t) => canSeeTag(game.tagDefs, viewer, viewerTags, t) && tagPasses(t))
				.map(tagRow);
			break;
		}
		case 'viewer-tags': {
			if (viewer.kind !== 'player') {
				rows = [];
				break;
			}
			rows = [...visibleTagsOf(viewer.id)].filter(tagPasses).map(tagRow);
			break;
		}
	}

	if (query.defaults) {
		const defaults = query.defaults;
		rows = rows.map((r) => {
			const out = { ...r };
			for (const [k, v] of Object.entries(defaults)) out[k] ??= v;
			return out;
		});
	}

	for (const { key, dir } of [...(query.orderBy ?? [])].reverse()) {
		rows = [...rows].sort((a, b) => compare(a[key] ?? null, b[key] ?? null, dir));
	}
	const limit = Math.min(query.limit ?? MAX_ROWS, MAX_ROWS);
	return rows.slice(0, limit).map((r) => {
		const out: Row = {};
		for (const col of query.select) out[col] = r[col] ?? null;
		return out;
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

/** An info widget's block for one viewer, or null if it has nothing to show. */
export function infoBlockFor(
	widget: InfoWidget,
	viewer: Viewer,
	ctx: QueryContext,
): InfoBlock | null {
	const rows = runQuery(widget.query, viewer, ctx);
	if (rows.length === 0) return null;
	const columns = [...widget.query.select];
	return {
		kind: 'info',
		id: widget.id,
		...(widget.title !== undefined && { title: widget.title }),
		...(widget.template !== undefined && { template: widget.template }),
		columns,
		...(widget.headings && { headings: widget.headings.slice(0, columns.length) }),
		rows: rows.map((r) => columns.map((c) => cell(r[c] ?? null))),
	};
}

function cell(v: DataValue): DataValue {
	return typeof v === 'string' ? v.slice(0, 200) : v;
}
