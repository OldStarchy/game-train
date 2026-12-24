import type Anthropic from '@anthropic-ai/sdk';
import type { Programme } from '../engine/programme';
import type { GameState } from '../engine/game';
import { listChanges, outline, type ChangeLine } from './draft';
import { AiError, costOf, type AiProvider, type AiRequest, type ModelId } from './provider';
import { systemPrompt, type Mode } from './reference';
import { activityFor, toolsFor, Workspace, type GameFix } from './tools';

/** Requests in one turn, so a confused turn can't run up a bill. */
const MAX_ROUNDS = 40;
/** Tries at one request before giving up on the connection. */
const MAX_ATTEMPTS = 5;

/** Changes for the host to accept or discard. */
export interface Proposal {
	/** The programme the changes were made to, and with them made. */
	base: Programme;
	draft: Programme;
	changes: ChangeLine[];
	fix: GameFix | null;
}

export interface TurnStart {
	mode: Mode;
	/** The conversation so far; the turn is added to a copy of it. */
	messages: readonly Anthropic.MessageParam[];
	request: string;
	/** The programme now, and a proposal still waiting for an answer to carry on from. */
	current: Programme;
	pending: Proposal | null;
	game: () => { state: GameState; hideSecrets: boolean } | null;
}

export interface TurnOptions {
	provider: AiProvider;
	model: ModelId;
	mode: Mode;
	signal: AbortSignal;
	/** Something to show: words so far, or what it's doing. */
	onText: (soFar: string) => void;
	onTextDone: (text: string) => void;
	onActivity: (what: string) => void;
	onCost: (dollars: number) => void;
	/** Resolves when it's worth trying again after `attempt` tries. */
	untilReconnected: (attempt: number) => Promise<void>;
}

export interface TurnResult {
	messages: Anthropic.MessageParam[];
	proposal: Proposal | null;
}

/** A request being worked on. It outlives a failure, so it can be carried on with. */
export interface Turn {
	messages: Anthropic.MessageParam[];
	base: Programme;
	workspace: Workspace;
}

export function startTurn(o: TurnStart): Turn {
	const workspace = new Workspace(o.mode, o.pending?.draft ?? o.current, o.game);
	workspace.fix = o.pending?.fix ?? null;
	const waiting = o.pending
		? '\n(The host hasn’t accepted your last changes yet; the draft includes them.)'
		: '';
	return {
		base: o.pending?.base ?? o.current,
		workspace,
		messages: [
			...o.messages,
			{
				role: 'user',
				content: [
					{
						type: 'text',
						text: `<draft_outline>\n${outline(workspace.draft)}\n</draft_outline>${waiting}`,
					},
					{ type: 'text', text: o.request },
				],
			},
		],
	};
}

/**
 * Work on a turn until there's an answer. If this throws, `turn` holds
 * everything finished so far, ready to be run again.
 */
export async function runTurn(o: TurnOptions, turn: Turn): Promise<TurnResult> {
	const { base, workspace, messages } = turn;
	const system = systemPrompt(o.mode);
	const tools = toolsFor(o.mode);

	for (let round = 0; ; round++) {
		if (round === MAX_ROUNDS)
			throw new AiError('That took a lot of steps, so I stopped to check. Carry on if you like.');
		const reply = await sendPersistently(o, { system, tools, messages });
		o.onCost(costOf(o.model, reply.usage));

		if (reply.stop_reason === 'refusal')
			throw new AiError('Claude declined that request. Try asking in another way.', 'declined');
		if (reply.stop_reason === 'max_tokens') {
			// It may stop partway through a tool call, so none of it can be used.
			o.onText('');
			messages.push({
				role: 'user',
				content:
					'(Your last reply was too long and was cut off, so none of it was used. Do less in each step.)',
			});
			continue;
		}

		// Sent back exactly as it came, thinking included.
		messages.push({ role: 'assistant', content: reply.content });
		const text = reply.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
		if (text.trim() !== '') o.onTextDone(text);
		if (reply.stop_reason !== 'tool_use') break;

		const results: Anthropic.ToolResultBlockParam[] = [];
		for (const block of reply.content) {
			if (block.type !== 'tool_use') continue;
			o.onActivity(activityFor(block.name, block.input));
			let content: string;
			let failed = false;
			try {
				content = workspace.run(block.name, block.input);
			} catch (e) {
				content = e instanceof Error ? e.message : String(e);
				failed = true;
			}
			results.push({
				type: 'tool_result',
				tool_use_id: block.id,
				content,
				...(failed && { is_error: true }),
			});
		}
		messages.push({ role: 'user', content: results });
	}

	const changes = listChanges(base, workspace.draft);
	return {
		messages,
		proposal:
			changes.length === 0 && workspace.fix === null
				? null
				: { base, draft: workspace.draft, changes, fix: workspace.fix },
	};
}

/** Send a request, again if the connection drops. */
async function sendPersistently(
	o: TurnOptions,
	request: Pick<AiRequest, 'system' | 'tools' | 'messages'>,
): Promise<Anthropic.Message> {
	for (let attempt = 1; ; attempt++) {
		o.onActivity('Thinking');
		try {
			return await o.provider.send({
				...request,
				model: o.model,
				signal: o.signal,
				onText: o.onText,
				onToolInput: (tool, soFar) => {
					o.onActivity(activityFor(tool, soFar));
				},
			});
		} catch (e) {
			const dropped = e instanceof AiError && e.problem === 'dropped';
			if (!dropped || attempt === MAX_ATTEMPTS) throw e;
			o.onText('');
			o.onActivity('Reconnecting');
			await o.untilReconnected(attempt);
			o.signal.throwIfAborted();
		}
	}
}
