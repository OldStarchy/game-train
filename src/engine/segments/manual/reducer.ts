import { assertNever } from '../../../lib/assertNever';
import type { UserId } from '../../../protocol/topics';
import type { WidgetInput, WidgetSpec } from '../../../protocol/widgetSchemas';
import type { ReducerContext, ReducerResult } from '../../context';
import {
	emptyBuzz,
	isTargeted,
	type BuzzPress,
	type ManualSettings,
	type ManualState,
	type Prompt,
	type SelectorMatcher,
	type Targets,
} from './state';

/** Manual mode needs the game to resolve tag selectors. */
export interface ManualContext extends ReducerContext {
	matches: SelectorMatcher;
}

export type ManualAction =
	// Host actions
	| { type: 'push'; widget: WidgetSpec; targets: Targets }
	/**
	 * Change what's showing (e.g. fix a typo) without starting a new prompt:
	 * answers, drafts on players' devices and buzzes are kept. Must be the same
	 * widget kind.
	 */
	| { type: 'update'; widget: WidgetSpec; targets: Targets }
	| { type: 'clear' }
	| { type: 'lock' }
	/** Clear buzzes and re-open; the current winner (if any) is kept out. */
	| { type: 'rearm' }
	| { type: 'settings'; settings: Partial<ManualSettings> }
	// From devices and the clock
	| { type: 'input'; from: UserId; promptId: number; input: WidgetInput; receivedAt: number }
	| { type: 'tick' };

/**
 * The undo label for a host action that changes what's showing, or null for
 * actions that aren't undone (player input, ticks, settings). The game keeps
 * the undo stack.
 */
export function manualUndoLabel(action: ManualAction): string | null {
	switch (action.type) {
		case 'push':
			return `show ${action.widget.kind}`;
		case 'update':
			return `edit ${action.widget.kind}`;
		case 'clear':
			return 'clear screen';
		case 'lock':
			return 'lock answers';
		case 'rearm':
			return 're-arm buzzers';
		case 'settings':
		case 'input':
		case 'tick':
			return null;
		default:
			return assertNever(action);
	}
}

export function reduceManual(
	state: ManualState,
	action: ManualAction,
	ctx: ManualContext,
): ReducerResult<ManualState> {
	switch (action.type) {
		case 'push': {
			const prompt: Prompt = {
				id: state.nextPromptId,
				widget: action.widget,
				targets: action.targets,
				openedAt: ctx.now,
				locked: false,
				responses: {},
				buzz: emptyBuzz(),
			};
			return { state: { ...state, nextPromptId: state.nextPromptId + 1, prompt } };
		}

		case 'update': {
			const prompt = state.prompt;
			if (!prompt || prompt.widget.kind !== action.widget.kind) return { state };
			return {
				state: {
					...state,
					prompt: {
						...prompt,
						widget: action.widget,
						targets: action.targets,
						responses: compatibleResponses(action.widget, prompt.responses),
					},
				},
			};
		}

		case 'clear':
			if (!state.prompt) return { state };
			return { state: { ...state, prompt: null } };

		case 'lock':
			if (!state.prompt || state.prompt.locked) return { state };
			return { state: { ...state, prompt: { ...state.prompt, locked: true } } };

		case 'rearm': {
			const prompt = state.prompt;
			if (prompt?.widget.kind !== 'buzzer') return { state };
			const excluded = prompt.buzz.winner
				? [...prompt.buzz.excluded, prompt.buzz.winner]
				: prompt.buzz.excluded;
			return {
				state: { ...state, prompt: { ...prompt, locked: false, buzz: emptyBuzz(excluded) } },
			};
		}

		case 'settings':
			return { state: { ...state, settings: { ...state.settings, ...action.settings } } };

		case 'input':
			return applyInput(state, action, ctx);

		case 'tick':
			return judge(state, ctx);

		default:
			return assertNever(action);
	}
}

function compatibleResponses(
	widget: WidgetSpec,
	responses: Prompt['responses'],
): Prompt['responses'] {
	const kept: Record<UserId, Prompt['responses'][string]> = {};
	for (const [userId, r] of Object.entries(responses)) {
		if (widget.kind === 'text-input' && r.kind === 'text') {
			kept[userId] = { kind: 'text', value: r.value.slice(0, widget.maxLength) };
		} else if (widget.kind === 'choice' && r.kind === 'choice') {
			if (r.index < widget.options.length) kept[userId] = r;
		}
	}
	return kept;
}

function applyInput(
	state: ManualState,
	action: Extract<ManualAction, { type: 'input' }>,
	ctx: ManualContext,
): ReducerResult<ManualState> {
	const prompt = state.prompt;
	// Stale prompts, locked prompts and players who weren't asked are ignored.
	if (!prompt || prompt.id !== action.promptId || prompt.locked) return { state };
	if (!isTargeted(prompt, action.from, ctx.matches)) return { state };

	const { input } = action;
	switch (input.kind) {
		case 'buzz': {
			if (prompt.widget.kind !== 'buzzer') return { state };
			const buzz = prompt.buzz;
			if (buzz.excluded.includes(action.from)) return { state };
			if (buzz.presses.some((p) => p.userId === action.from)) return { state };
			// Arrived after judging started or finished: recorded, but can't win.
			const late =
				buzz.winner !== null || (buzz.judgeAt !== null && action.receivedAt > buzz.judgeAt);
			// A claimed time can't be before the buzzer opened or after it arrived,
			// so a tampered device can't buzz "in the past".
			const at = state.settings.trustTimestamps
				? clamp(input.at, prompt.openedAt, action.receivedAt)
				: action.receivedAt;
			const press: BuzzPress = {
				userId: action.from,
				at,
				receivedAt: action.receivedAt,
				late,
				...(state.settings.trustTimestamps && input.error !== undefined && { error: input.error }),
			};
			const judgeAt = buzz.judgeAt ?? action.receivedAt + state.settings.buzzWindowMs;
			const next: ManualState = {
				...state,
				prompt: { ...prompt, buzz: { ...buzz, presses: [...buzz.presses, press], judgeAt } },
			};
			// Judge immediately if the window has somehow already passed.
			if (buzz.winner === null && ctx.now >= judgeAt) return judge(next, ctx);
			return buzz.winner === null ? { state: next, wakeAt: judgeAt } : { state: next };
		}
		case 'text':
			if (prompt.widget.kind !== 'text-input') return { state };
			return withResponse(state, prompt, action.from, {
				kind: 'text',
				value: input.value.slice(0, prompt.widget.maxLength),
			});
		case 'choice':
			if (prompt.widget.kind !== 'choice' || input.index >= prompt.widget.options.length) {
				return { state };
			}
			return withResponse(state, prompt, action.from, { kind: 'choice', index: input.index });
		default:
			return assertNever(input);
	}
}

function withResponse(
	state: ManualState,
	prompt: Prompt,
	from: UserId,
	response: Prompt['responses'][string],
): ReducerResult<ManualState> {
	return {
		state: {
			...state,
			prompt: { ...prompt, responses: { ...prompt.responses, [from]: response } },
		},
	};
}

/** Award the buzz to the earliest press once the judging window has passed. */
function judge(state: ManualState, ctx: ReducerContext): ReducerResult<ManualState> {
	const prompt = state.prompt;
	if (!prompt || prompt.widget.kind !== 'buzzer') return { state };
	const { buzz } = prompt;
	if (buzz.winner !== null || buzz.judgeAt === null) return { state };
	if (ctx.now < buzz.judgeAt) return { state, wakeAt: buzz.judgeAt };

	let best: BuzzPress | undefined;
	for (const p of buzz.presses) {
		if (p.late) continue;
		if (
			best === undefined ||
			p.at < best.at ||
			(p.at === best.at && p.receivedAt < best.receivedAt)
		) {
			best = p;
		}
	}
	if (best === undefined) return { state };
	return { state: { ...state, prompt: { ...prompt, buzz: { ...buzz, winner: best.userId } } } };
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(Math.max(value, min), max);
}
