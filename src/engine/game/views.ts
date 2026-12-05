import type { Block, View } from '../../protocol/messages';
import type { UserId } from '../../protocol/topics';
import { manualPromptBlock } from '../segments/manual';
import { infoBlockFor, type QueryContext } from './query';
import { playerMatches } from './reducer';

/**
 * What one player's device should show: the standing info widgets (as that
 * player may see them), then the current prompt if they're being asked
 * something. Contains nothing that player isn't allowed to know.
 */
export function gameViewFor(userId: UserId, ctx: QueryContext): View {
	const viewer = { kind: 'player', id: userId } as const;
	const blocks: Block[] = [];
	for (const widget of ctx.game.layout) {
		const block = infoBlockFor(widget, viewer, ctx);
		if (block) blocks.push(block);
	}
	const prompt = manualPromptBlock(ctx.game.manual, userId, (id, selector) =>
		playerMatches(ctx.game, id, selector),
	);
	if (prompt) blocks.push(prompt);
	return { screen: 'layout', blocks };
}
