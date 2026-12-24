import { AiError, type AiProvider } from './provider';

const MAX_TOKENS = 32_000;

/**
 * Claude with the host's own key, called straight from their browser. The key
 * goes nowhere but Anthropic's API.
 */
export function ownKeyProvider(apiKey: string): AiProvider {
	return {
		async send({ model, system, tools, messages, signal, onText }) {
			// Loaded when first needed: most hosts never use the assistant.
			const { default: Anthropic } = await import('@anthropic-ai/sdk');
			const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
			try {
				const stream = client.messages.stream(
					{
						model,
						max_tokens: MAX_TOKENS,
						// The reference is the same for every request, and the conversation
						// only grows, so both are cached.
						system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
						cache_control: { type: 'ephemeral' },
						tools,
						messages,
					},
					{ signal },
				);
				stream.on('text', (_, soFar) => {
					onText(soFar);
				});
				return await stream.finalMessage();
			} catch (e) {
				if (signal.aborted) throw e;
				if (e instanceof Anthropic.AuthenticationError)
					throw new AiError("Anthropic didn't accept that key. Check it, or add another.", true);
				if (e instanceof Anthropic.PermissionDeniedError)
					throw new AiError("That key isn't allowed to use this model.", true);
				if (e instanceof Anthropic.RateLimitError)
					throw new AiError('Too many requests for this key right now. Try again in a minute.');
				if (e instanceof Anthropic.APIConnectionError)
					throw new AiError("Couldn't reach Anthropic. Check your connection.");
				if (e instanceof Anthropic.APIError)
					// Out of credit arrives here, with a message that says so.
					throw new AiError(`Anthropic said: ${e.message}`);
				throw e;
			}
		},
	};
}
