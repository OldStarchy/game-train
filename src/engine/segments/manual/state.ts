import type { UserId } from '../../../protocol/topics';
import type { WidgetSpec } from '../../../protocol/widgetSchemas';

/**
 * Manual mode: the host's improvisation toolkit. The host pushes any widget
 * to everyone, chosen players or a selector, collects responses and judges
 * buzzers. Scores, tags and undo belong to the game (`engine/game`), which
 * runs this as a round type.
 */

export interface ManualSettings {
	/** After the first buzz, wait this long for earlier-stamped presses still in flight. */
	buzzWindowMs: number;
	/**
	 * Judge buzzes by the devices' calibrated timestamps (fair across network
	 * delay; fine among friends). If false, by arrival order only (for
	 * audiences who might fake timestamps).
	 */
	trustTimestamps: boolean;
}

export const DEFAULT_SETTINGS: ManualSettings = { buzzWindowMs: 300, trustTimestamps: true };

export interface BuzzPress {
	userId: UserId;
	/** Host time the press is judged by. */
	at: number;
	receivedAt: number;
	/** Arrived after judging began; recorded but can't win. */
	late: boolean;
	/**
	 * How far `at` could be off (the device's clock-sync error bound), ms. Absent
	 * when judging by arrival order, or for presses saved before it existed.
	 */
	error?: number;
}

export interface BuzzState {
	presses: readonly BuzzPress[];
	/** Judge once the host clock reaches this; null until the first press. */
	judgeAt: number | null;
	winner: UserId | null;
	/** Players who already won and answered wrong, kept out after a re-arm. */
	excluded: readonly UserId[];
}

export type Response = { kind: 'text'; value: string } | { kind: 'choice'; index: number };

/** Who a prompt is for: every member, listed players, or a tag selector. */
export type Targets = 'all' | readonly UserId[] | { selector: string };

export interface Prompt {
	id: number;
	widget: WidgetSpec;
	/** Who sees it. */
	targets: Targets;
	openedAt: number;
	/** No more responses accepted. */
	locked: boolean;
	responses: Readonly<Record<UserId, Response>>;
	buzz: BuzzState;
}

export interface ManualState {
	settings: ManualSettings;
	nextPromptId: number;
	prompt: Prompt | null;
}

export function initialManualState(settings: Partial<ManualSettings> = {}): ManualState {
	return {
		settings: { ...DEFAULT_SETTINGS, ...settings },
		nextPromptId: 1,
		prompt: null,
	};
}

export function emptyBuzz(excluded: readonly UserId[] = []): BuzzState {
	return { presses: [], judgeAt: null, winner: null, excluded };
}

/** Resolves a tag selector for a player; supplied by the game. */
export type SelectorMatcher = (userId: UserId, selector: string) => boolean;

export function isTargeted(prompt: Prompt, userId: UserId, matches: SelectorMatcher): boolean {
	const { targets } = prompt;
	if (targets === 'all') return true;
	if ('selector' in targets) return matches(userId, targets.selector);
	return targets.includes(userId);
}
