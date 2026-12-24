import type { Block, View } from '../../protocol/messages';
import type { UserId } from '../../protocol/topics';
import type { WidgetContent, WidgetSpec } from '../../protocol/widgetSchemas';
import { resolveWidget } from '../widget/resolve';
import { manualPromptBlock } from '../segments/manual';
import { infoBlockFor, type QueryContext } from './query';
import { RECAP_PAGE, recapPage, SCREEN_RECAP_PAGE } from './history';
import { playerMatches } from './reducer';
import { SCREEN_VIEWER } from './tags';
import type { GameState } from './state';

/** A custom widget evaluated for a player, or for the host and shared screens (null). */
export function widgetContent(
	game: GameState,
	widget: string,
	viewer: UserId | null,
): Extract<WidgetContent, { kind: 'custom' }> {
	const def = game.widgets.find((w) => w.id === widget);
	const missing = {
		el: 'text',
		text: "This screen doesn't exist any more.",
		size: 'normal',
	} as const;
	return {
		kind: 'custom',
		children: def ? resolveWidget(def, viewer, game).children : [missing],
	};
}

/**
 * What one player's device should show: the standing info widgets (as that
 * player may see them), then the current prompt if they're being asked
 * something. Contains nothing that player isn't allowed to know.
 *
 * `pages` holds the page this device asked to see of each info block, by
 * block id; blocks not in it show their preview.
 */
export function gameViewFor(
	userId: UserId,
	ctx: QueryContext,
	pages: ReadonlyMap<string, number> = new Map(),
): View {
	const viewer = { kind: 'player', id: userId } as const;
	const blocks: Block[] = [];
	for (const widget of ctx.game.layout) {
		const block = infoBlockFor(widget, viewer, ctx, pages.get(widget.id) ?? null);
		if (block) blocks.push(block);
	}
	const { game } = ctx;
	// The recap takes over: the game is being looked back on, not played.
	if (game.history.showing) {
		const page = pages.get('recap') ?? 0;
		blocks.push({ kind: 'recap', ...recapPage(game.history, page, RECAP_PAGE) });
		return { screen: 'layout', blocks };
	}
	if (game.guide.players.trim()) blocks.push({ kind: 'guide', text: game.guide.players });
	const prompt = manualPromptBlock(
		game.manual,
		userId,
		(id, selector) => playerMatches(game, id, selector),
		(widget) => widgetContent(game, widget, userId),
	);
	if (prompt) blocks.push(prompt);
	return { screen: 'layout', blocks };
}

/**
 * What a shared screen (a TV) should show: a prompt aimed at screens, else the
 * programme's screen widget, else whatever everyone is being asked, so the
 * room can read along. Only holds what everyone may know, except for what a
 * programme's own widget chooses to put there.
 */
export function screenViewFor(ctx: QueryContext): View {
	const { game } = ctx;
	const { showing } = game.history;
	if (showing) {
		return {
			screen: 'shared',
			content: null,
			buzzed: null,
			info: [],
			recap: recapPage(game.history, showing.page, SCREEN_RECAP_PAGE),
		};
	}
	const { prompts } = game.manual;
	const aimed = prompts.findLast((p) => p.targets === 'screens');
	const mirrored = game.screen === null ? prompts.findLast((p) => p.targets === 'all') : undefined;
	const prompt = aimed ?? mirrored;
	const widget: WidgetSpec | undefined =
		prompt?.widget ?? (game.screen === null ? undefined : { kind: 'custom', widget: game.screen });
	const winner = prompt?.buzz.winner ?? null;
	return {
		screen: 'shared',
		recap: null,
		content:
			widget === undefined
				? null
				: widget.kind === 'custom'
					? widgetContent(game, widget.widget, null)
					: widget,
		buzzed: ctx.players.find((p) => p.userId === winner)?.name ?? null,
		// The programme's own widget gets the whole screen.
		info:
			widget?.kind === 'custom'
				? []
				: game.layout.flatMap((w) => {
						const block = infoBlockFor(w, SCREEN_VIEWER, ctx, null);
						return block ? [block] : [];
					}),
	};
}
