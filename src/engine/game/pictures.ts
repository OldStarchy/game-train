import type { Drawing } from '../../protocol/drawing';
import type { View } from '../../protocol/messages';
import type { WidgetNode } from '../../protocol/customWidget';
import type { GameState } from './state';

/**
 * Drawings people made. Everything else (answers, game data, history) refers
 * to one by id, so it's stored once and sent to a device once.
 */
export type Pictures = Readonly<Record<string, Drawing>>;

/** Above this many, those nothing refers to any more are let go. */
const TIDY_ABOVE = 60;
/** At most this many are kept, newest first: they have to fit in the host's storage. */
const MAX_PICTURES = 150;

const numberOf = (id: string) => Number(id.slice('pic-'.length));

export function addPicture(state: GameState, drawing: Drawing): { state: GameState; id: string } {
	const id = `pic-${String(state.nextPicture)}`;
	let pictures: Pictures = { ...state.pictures, [id]: drawing };
	if (Object.keys(pictures).length > TIDY_ABOVE) {
		// Ids are distinctive, so what mentions one is found by looking for it.
		const elsewhere = JSON.stringify({ ...state, pictures: undefined });
		const used = new Set(elsewhere.match(/pic-\d+/g));
		const keep = Object.keys(pictures)
			.filter((p) => p === id || used.has(p))
			.sort((a, b) => numberOf(b) - numberOf(a))
			.slice(0, MAX_PICTURES);
		pictures = Object.fromEntries(
			keep.flatMap((p) => {
				const kept = pictures[p];
				return kept ? [[p, kept]] : [];
			}),
		);
	}
	return { state: { ...state, pictures, nextPicture: state.nextPicture + 1 }, id };
}

function inNodes(nodes: readonly WidgetNode[]): string[] {
	return nodes.flatMap((n) =>
		n.el === 'picture' ? [n.picture] : 'children' in n ? inNodes(n.children) : [],
	);
}

/** The pictures a view shows, which its device needs to be sent. */
export function picturesIn(view: View): string[] {
	const inContent = (c: Extract<View, { screen: 'shared' }>['content']) =>
		c?.kind === 'custom' ? inNodes(c.children) : c?.kind === 'picture' ? [c.picture] : [];
	const inRecap = (r: { entries: readonly { picture?: string | undefined }[] } | null) =>
		r?.entries.flatMap((e) => (e.picture === undefined ? [] : [e.picture])) ?? [];
	switch (view.screen) {
		case 'lobby':
			return [];
		case 'shared':
			return [...inContent(view.content), ...inRecap(view.recap)];
		case 'layout':
			return view.blocks.flatMap((b) => {
				if (b.kind === 'recap') return inRecap(b);
				if (b.kind !== 'prompt') return [];
				const own = b.state.kind === 'drawing' ? b.state.submitted : null;
				return [...inContent(b.widget), ...(own === null ? [] : [own])];
			});
	}
}
