import type Anthropic from '@anthropic-ai/sdk';
import type { Programme } from '../engine/programme';
import type { GameState } from '../engine/game';
import { listChanges, outline, type ChangeLine } from './draft';
import { AiError, costOf, type AiProvider, type ModelId } from './provider';
import { systemPrompt, type Mode } from './reference';
import { activityFor, toolsFor, Workspace, type GameFix } from './tools';

/** Requests in one turn, so a confused turn can't run up a bill. */
const MAX_ROUNDS = 40;

/** Changes for the host to accept or discard. */
export interface Proposal {
	/** The programme the changes were made to, and with them made. */
	base: Programme;
	draft: Programme;
	changes: ChangeLine[];
	fix: GameFix | null;
}

export interface TurnOptions {
	provider: AiProvider;
	model: ModelId;
	mode: Mode;
	/** The conversation so far; the turn is added to a copy of it. */
	messages: readonly Anthropic.MessageParam[];
	request: string;
	/** The programme now, and a proposal still waiting for an answer to carry on from. */
	current: Programme;
	pending: Proposal | null;
	game: () => { state: GameState; hideSecrets: boolean } | null;
	signal: AbortSignal;
	/** Something to show: words so far, or what it's doing. */
	onText: (soFar: string) => void;
	onTextDone: (text: string) => void;
	onActivity: (what: string) => void;
	onCost: (dollars: number) => void;
}

export interface TurnResult {
	messages: Anthropic.MessageParam[];
	proposal: Proposal | null;
}

/** One request from the host: Claude works on its draft until it has an answer. */
export async function runTurn(o: TurnOptions): Promise<TurnResult> {
	const base = o.pending?.base ?? o.current;
	const workspace = new Workspace(o.mode, o.pending?.draft ?? o.current, o.game);
	workspace.fix = o.pending?.fix ?? null;
	const system = systemPrompt(o.mode);
	const tools = toolsFor(o.mode);
	const messages: Anthropic.MessageParam[] = [
		...o.messages,
		{
			role: 'user',
			content: [
				{
					type: 'text',
					text: `<draft_outline>\n${outline(workspace.draft)}\n</draft_outline>${
						o.pending
							? '\n(The host hasn’t accepted your last changes yet; the draft includes them.)'
							: ''
					}`,
				},
				{ type: 'text', text: o.request },
			],
		},
	];

	for (let round = 0; ; round++) {
		if (round === MAX_ROUNDS)
			throw new AiError(
				'That took too many steps, so I stopped. Try asking for a smaller part of it.',
			);
		const reply = await o.provider.send({
			model: o.model,
			system,
			tools,
			messages,
			signal: o.signal,
			onText: o.onText,
		});
		o.onCost(costOf(o.model, reply.usage));
		// Sent back exactly as it came, thinking included.
		messages.push({ role: 'assistant', content: reply.content });
		const text = reply.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
		if (text.trim() !== '') o.onTextDone(text);

		if (reply.stop_reason === 'refusal')
			throw new AiError('Claude declined that request. Try asking in another way.');
		if (reply.stop_reason === 'max_tokens')
			throw new AiError('That was too much to do in one go. Try asking for a smaller part of it.');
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
