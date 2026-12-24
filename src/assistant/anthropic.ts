import { AiError, type AiProvider } from './provider';
import { watchForStall } from './stall';

const MAX_TOKENS = 32_000;

/**
 * Claude with the host's own key, called straight from their browser. The key
 * goes nowhere but Anthropic's API.
 */
export function ownKeyProvider(apiKey: string): AiProvider {
	return {
		async send({ model, system, tools, messages, signal, onText, onToolInput }) {
			// Loaded when first needed: most hosts never use the assistant.
			const { default: Anthropic } = await import('@anthropic-ai/sdk');
			const stall = watchForStall();
			const client = new Anthropic({
				apiKey,
				dangerouslyAllowBrowser: true,
				fetch: stall.fetch,
			});
			try {
				const stream = client.messages.stream(
					{
						model,
						max_tokens: MAX_TOKENS,
						// The reference is the same for every request, and the conversation
						// only grows, so both are cached.
						system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
						cache_control: { type: 'ephemeral' },
						// Tool calls can take minutes to write. Send them as they're written,
						// so there's something to show and the connection isn't silent.
						tools: tools.map((tool) => ({ ...tool, eager_input_streaming: true })),
						messages,
					},
					{ signal: AbortSignal.any([signal, stall.signal]) },
				);
				let tool = '';
				stream.on('streamEvent', (event) => {
					if (event.type !== 'content_block_start' || event.content_block.type !== 'tool_use')
						return;
					tool = event.content_block.name;
					onToolInput(tool, {});
				});
				stream.on('inputJson', (_, soFar) => {
					onToolInput(tool, soFar);
				});
				stream.on('text', (_, soFar) => {
					onText(soFar);
				});
				return await stream.finalMessage();
			} catch (e) {
				if (signal.aborted) throw e;
				if (e instanceof Anthropic.AuthenticationError)
					throw new AiError(
						"Anthropic didn't accept that key. Check it, or add another.",
						'bad-key',
					);
				if (e instanceof Anthropic.PermissionDeniedError)
					throw new AiError("That key isn't allowed to use this model.", 'bad-key');
				if (e instanceof Anthropic.RateLimitError)
					throw new AiError('Too many requests for this key right now. Try again in a minute.');
				if (stall.signal.aborted || e instanceof Anthropic.APIConnectionError)
					throw new AiError("Couldn't reach Anthropic. Check your connection.", 'dropped');
				if (e instanceof Anthropic.APIError) {
					// An error partway through a reply has no status.
					const status: unknown = e.status;
					const passing = typeof status !== 'number' || status >= 500;
					// Out of credit arrives here, with a message that says so.
					throw new AiError(`Anthropic said: ${e.message}`, passing ? 'dropped' : 'other');
				}
				// A reply cut off partway, or garbled.
				if (e instanceof Anthropic.AnthropicError)
					throw new AiError('The connection to Anthropic was cut off.', 'dropped');
				throw e;
			} finally {
				stall.stop();
			}
		},
	};
}
