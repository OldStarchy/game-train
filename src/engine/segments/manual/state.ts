import type { UserId } from '../../../protocol/topics';
import type { WidgetSpec } from '../../../protocol/widgetSchemas';

/**
 * Manual mode: the host's improvisation toolkit. The host pushes any widget
 * to everyone, chosen players or a selector, collects responses and judges
 * buzzers. Different players can be shown different prompts at once, and a
 * set of prompts can be staged and published together as a scene. Scores, tags and undo belong to the game (`engine/game`), which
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

export type Response =
	| { kind: 'text'; value: string }
	| { kind: 'number'; value: number }
	| { kind: 'choice'; index: number }
	/** A drawing, by the id the game keeps it under. */
	| { kind: 'picture'; picture: string };

/** Who a prompt is for: every player, listed players, a tag selector, or the shared screens. */
export type Targets = 'all' | 'screens' | readonly UserId[] | { selector: string };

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

/** A prompt prepared for the next scene, not yet shown to anyone. */
export interface StagedPrompt {
	id: number;
	widget: WidgetSpec;
	targets: Targets;
}

export interface ManualState {
	settings: ManualSettings;
	nextPromptId: number;
	/**
	 * What's showing, oldest first. Several can be live at once for different
	 * players; each player sees the newest one that targets them.
	 */
	prompts: readonly Prompt[];
	/** The next scene: prompts the host is preparing to publish together. */
	staged: readonly StagedPrompt[];
	nextStagedId: number;
}

export function initialManualState(settings: Partial<ManualSettings> = {}): ManualState {
	return {
		settings: { ...DEFAULT_SETTINGS, ...settings },
		nextPromptId: 1,
		prompts: [],
		staged: [],
		nextStagedId: 1,
	};
}

export function emptyBuzz(excluded: readonly UserId[] = []): BuzzState {
	return { presses: [], judgeAt: null, winner: null, excluded };
}

/** Resolves a tag selector for a player; supplied by the game. */
export type SelectorMatcher = (userId: UserId, selector: string) => boolean;

export function isTargeted(
	prompt: { targets: Targets },
	userId: UserId,
	matches: SelectorMatcher,
): boolean {
	const { targets } = prompt;
	if (targets === 'all') return true;
	if (targets === 'screens') return false;
	if ('selector' in targets) return matches(userId, targets.selector);
	return targets.includes(userId);
}

/** The prompt a player sees: the newest live prompt that targets them. */
export function promptFor(
	state: ManualState,
	userId: UserId,
	matches: SelectorMatcher,
): Prompt | null {
	for (let i = state.prompts.length - 1; i >= 0; i--) {
		const prompt = state.prompts[i];
		if (prompt && isTargeted(prompt, userId, matches)) return prompt;
	}
	return null;
}

/**
 * Whether `newer` certainly hides `older` from everyone it targets, whatever
 * tags players hold. Selector targets can change who they reach, so they're
 * never assumed to cover anything but themselves.
 */
export function covers(newer: Targets, older: Targets): boolean {
	if (newer === 'screens' || older === 'screens') return newer === older;
	if (newer === 'all') return true;
	if (older === 'all') return false;
	if ('selector' in newer || 'selector' in older) {
		return 'selector' in newer && 'selector' in older && newer.selector === older.selector;
	}
	return older.every((id) => newer.includes(id));
}
