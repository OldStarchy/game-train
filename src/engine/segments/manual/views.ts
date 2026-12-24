import { assertNever } from '../../../lib/assertNever';
import type { PromptBlock } from '../../../protocol/messages';
import type { UserId } from '../../../protocol/topics';
import type { WidgetContent, WidgetState } from '../../../protocol/widgetSchemas';
import {
	promptFor,
	type BuzzState,
	type ManualState,
	type Prompt,
	type SelectorMatcher,
} from './state';

/**
 * The prompt block one device should show (the newest prompt targeting it),
 * or null if it isn't being asked anything. Contains only that device's own response and buzz result.
 */
export function manualPromptBlock(
	state: ManualState,
	userId: UserId,
	matches: SelectorMatcher,
	/** Evaluates a custom widget for this device; supplied by the game. */
	resolve: (widget: string) => WidgetContent,
): PromptBlock | null {
	const prompt = promptFor(state, userId, matches);
	if (!prompt) return null;
	return {
		kind: 'prompt',
		promptId: prompt.id,
		widget: prompt.widget.kind === 'custom' ? resolve(prompt.widget.widget) : prompt.widget,
		state: widgetStateFor(prompt, userId),
	};
}

function widgetStateFor(prompt: Prompt, userId: UserId): WidgetState {
	const { widget } = prompt;
	switch (widget.kind) {
		case 'text':
		case 'flash':
		case 'custom':
		case 'picture':
			return { kind: 'none' };
		case 'number-input': {
			const r = prompt.responses[userId];
			return {
				kind: 'number-input',
				submitted: r?.kind === 'number' ? r.value : null,
				locked: prompt.locked,
			};
		}
		case 'buzzer': {
			const { buzz } = prompt;
			let status: Extract<WidgetState, { kind: 'buzzer' }>['status'];
			if (buzz.winner === userId) status = 'won';
			else if (buzz.winner !== null || buzz.excluded.includes(userId)) status = 'lost';
			else if (buzz.presses.some((p) => p.userId === userId)) status = 'pressed';
			else if (prompt.locked) status = 'locked';
			else status = 'armed';
			return { kind: 'buzzer', status };
		}
		case 'text-input': {
			const r = prompt.responses[userId];
			return {
				kind: 'text-input',
				submitted: r?.kind === 'text' ? r.value : null,
				locked: prompt.locked,
			};
		}
		case 'drawing': {
			const r = prompt.responses[userId];
			return {
				kind: 'drawing',
				submitted: r?.kind === 'picture' ? r.picture : null,
				locked: prompt.locked,
			};
		}
		case 'choice': {
			const r = prompt.responses[userId];
			return {
				kind: 'choice',
				selected: r?.kind === 'choice' ? r.index : null,
				locked: prompt.locked,
			};
		}
		default:
			return assertNever(widget);
	}
}

/** One press as the host should see it. */
export interface BuzzRank {
	userId: UserId;
	winner: boolean;
	/** Arrived after judging began, so it couldn't win. */
	late: boolean;
	/** How long after the winner, ms. Null while still judging (and for the winner, 0). */
	behindMs: number | null;
	/**
	 * The gap to the winner is within the two devices' combined clock-sync
	 * error, so the order between them isn't certain.
	 */
	tooCloseToCall: boolean;
}

/**
 * The presses in display order. While judging: arrival order, so rows don't
 * reshuffle as earlier-stamped presses arrive. Once judged: the winner, then
 * the rest by time, then presses that arrived too late.
 */
export function rankBuzzes(buzz: BuzzState): BuzzRank[] {
	const winner =
		buzz.winner === null ? undefined : buzz.presses.find((p) => p.userId === buzz.winner);
	if (!winner) {
		return [...buzz.presses]
			.sort((a, b) => a.receivedAt - b.receivedAt)
			.map((p) => ({
				userId: p.userId,
				winner: false,
				late: p.late,
				behindMs: null,
				tooCloseToCall: false,
			}));
	}
	const onTime = buzz.presses
		.filter((p) => !p.late)
		.sort((a, b) => a.at - b.at || a.receivedAt - b.receivedAt);
	const late = buzz.presses.filter((p) => p.late).sort((a, b) => a.at - b.at);
	return [...onTime, ...late].map((p) => {
		const behindMs = Math.max(0, p.at - winner.at);
		const isWinner = p.userId === winner.userId;
		return {
			userId: p.userId,
			winner: isWinner,
			late: p.late,
			behindMs,
			tooCloseToCall:
				!isWinner &&
				!p.late &&
				winner.error !== undefined &&
				p.error !== undefined &&
				behindMs <= winner.error + p.error,
		};
	});
}
