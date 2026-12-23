import { z } from 'zod';
import type { UserId } from '../../protocol/topics';

/**
 * Tags (docs/design.md, "Tags, game data and the schedule"). A tag is on
 * players and on other tags; a tag on a tag applies to everyone holding it.
 */

const PART = '[a-z0-9]+(?:-[a-z0-9]+)*';

/** `traitor`, `team::red`, `in-play`. Lowercase, digits and hyphens; one optional scope. */
export const TagNameSchema = z
	.string()
	.max(40)
	.regex(
		new RegExp(`^${PART}(?:::${PART})?$`),
		'Tags are lowercase words, optionally scope::value',
	);
export type TagName = z.infer<typeof TagNameSchema>;

/** A tag name or a whole scope (`team::*`). */
export const TagPatternSchema = z
	.string()
	.max(40)
	.regex(new RegExp(`^${PART}(?:::(?:${PART}|\\*))?$`), 'Expected a tag or scope::*');
export type TagPattern = z.infer<typeof TagPatternSchema>;

export type Visibility = 'everyone' | 'holders' | 'self' | 'host';

export interface TagDefinition {
	/** Who may know who holds the tag. */
	visibility: Visibility;
}

export interface TagGraph {
	/** Tags put directly on each player. */
	players: Readonly<Record<UserId, readonly TagName[]>>;
	/** Tags put on each tag. */
	tags: Readonly<Record<TagName, readonly TagName[]>>;
}

export const EMPTY_GRAPH: TagGraph = { players: {}, tags: {} };

export function scopeOf(tag: TagName): string | null {
	const i = tag.indexOf('::');
	return i === -1 ? null : tag.slice(0, i);
}

export function valueOf(tag: TagName): string {
	const i = tag.indexOf('::');
	return i === -1 ? tag : tag.slice(i + 2);
}

export function matchesPattern(tag: TagName, pattern: TagPattern): boolean {
	if (pattern.endsWith('::*')) return tag.startsWith(pattern.slice(0, -1));
	return tag === pattern;
}

/** `tags` plus, transitively, every tag on them. */
export function closure(graph: TagGraph, tags: Iterable<TagName>): Set<TagName> {
	const out = new Set<TagName>();
	const stack = [...tags];
	while (stack.length > 0) {
		const tag = stack.pop();
		if (tag === undefined || out.has(tag)) continue;
		out.add(tag);
		for (const t of graph.tags[tag] ?? []) stack.push(t);
	}
	return out;
}

/** A player's own tags plus everything they imply. */
export function effectiveTags(graph: TagGraph, userId: UserId): Set<TagName> {
	return closure(graph, graph.players[userId] ?? []);
}

/**
 * Why a player holds each effective tag: `null` for tags put on them
 * directly, otherwise the tag it came through (the nearest, breadth-first).
 */
export function tagSources(graph: TagGraph, userId: UserId): Map<TagName, TagName | null> {
	const out = new Map<TagName, TagName | null>();
	const queue: TagName[] = [];
	for (const t of graph.players[userId] ?? []) {
		if (!out.has(t)) {
			out.set(t, null);
			queue.push(t);
		}
	}
	for (let i = 0; i < queue.length; i++) {
		const via = queue[i];
		if (via === undefined) continue;
		for (const t of graph.tags[via] ?? []) {
			if (out.has(t)) continue;
			out.set(t, via);
			queue.push(t);
		}
	}
	return out;
}

/** Putting `tag` on `holder` would make a tag imply itself. */
export function wouldCycle(graph: TagGraph, holder: TagName, tag: TagName): boolean {
	return closure(graph, [tag]).has(holder);
}

/** The definition that applies: an exact one, else its scope's `scope::*`. */
export function definitionFor(
	defs: Readonly<Record<string, TagDefinition>>,
	tag: TagName,
): TagDefinition | undefined {
	const exact = defs[tag];
	if (exact) return exact;
	const scope = scopeOf(tag);
	return scope === null ? undefined : defs[`${scope}::*`];
}

/**
 * Who is looking: the host device (sees everything), a player, or a shared
 * screen the whole room can see (so only what everyone may know).
 */
export type Viewer = { kind: 'host' } | { kind: 'player'; id: UserId } | { kind: 'screen' };

export const HOST_VIEWER: Viewer = { kind: 'host' };
export const SCREEN_VIEWER: Viewer = { kind: 'screen' };

/**
 * Whether `viewer` may know that `subject` holds `tag`. Undefined tags are
 * host-only. `viewerTags` is the viewer's effective tags (for `holders`).
 */
export function canSeeHolding(
	defs: Readonly<Record<string, TagDefinition>>,
	viewer: Viewer,
	viewerTags: ReadonlySet<TagName>,
	subject: UserId,
	tag: TagName,
): boolean {
	if (viewer.kind === 'host') return true;
	const visibility = definitionFor(defs, tag)?.visibility ?? 'host';
	switch (visibility) {
		case 'everyone':
			return true;
		case 'holders':
			return viewerTags.has(tag);
		case 'self':
			return viewer.kind === 'player' && viewer.id === subject;
		case 'host':
			return false;
	}
}

/** Whether `viewer` may know the tag exists at all (for listing tags). */
export function canSeeTag(
	defs: Readonly<Record<string, TagDefinition>>,
	viewer: Viewer,
	viewerTags: ReadonlySet<TagName>,
	tag: TagName,
): boolean {
	if (viewer.kind === 'host') return true;
	const visibility = definitionFor(defs, tag)?.visibility ?? 'host';
	return visibility === 'everyone' || (visibility !== 'host' && viewerTags.has(tag));
}

// --- Graph edits (pure) -------------------------------------------------------

function toggle(list: readonly TagName[] | undefined, tag: TagName, on: boolean): TagName[] {
	const without = (list ?? []).filter((t) => t !== tag);
	return on ? [...without, tag] : without;
}

export function setPlayerTag(graph: TagGraph, userId: UserId, tag: TagName, on: boolean): TagGraph {
	return {
		...graph,
		players: { ...graph.players, [userId]: toggle(graph.players[userId], tag, on) },
	};
}

/** Returns null if it would create a cycle. */
export function setTagTag(
	graph: TagGraph,
	holder: TagName,
	tag: TagName,
	on: boolean,
): TagGraph | null {
	if (on && wouldCycle(graph, holder, tag)) return null;
	return { ...graph, tags: { ...graph.tags, [holder]: toggle(graph.tags[holder], tag, on) } };
}

/** Give a player `tag`, removing their other direct tags in the same scope (switching teams). */
export function moveTo(graph: TagGraph, userId: UserId, tag: TagName): TagGraph {
	const scope = scopeOf(tag);
	const kept = (graph.players[userId] ?? []).filter((t) => scope === null || scopeOf(t) !== scope);
	return { ...graph, players: { ...graph.players, [userId]: [...kept, tag] } };
}

/** Remove a tag from everything it's on, and everything on it. */
export function deleteTag(graph: TagGraph, tag: TagName): TagGraph {
	const players: Record<UserId, readonly TagName[]> = {};
	for (const [id, tags] of Object.entries(graph.players))
		players[id] = tags.filter((t) => t !== tag);
	const tags: Record<TagName, readonly TagName[]> = {};
	for (const [holder, list] of Object.entries(graph.tags)) {
		if (holder !== tag) tags[holder] = list.filter((t) => t !== tag);
	}
	return { players, tags };
}
