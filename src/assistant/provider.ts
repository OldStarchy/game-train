import type Anthropic from '@anthropic-ai/sdk';

/**
 * How the assistant reaches Claude (docs/design.md, "Connecting to Claude").
 * Now that's the host's own key, from their browser; a shared key behind a
 * server would be another implementation.
 */
export interface AiProvider {
	send(request: AiRequest): Promise<Anthropic.Message>;
}

export interface AiRequest {
	model: ModelId;
	system: string;
	tools: Anthropic.Tool[];
	messages: Anthropic.MessageParam[];
	signal: AbortSignal;
	/** Called with the reply so far as it's written. */
	onText: (soFar: string) => void;
}

/** Models to choose from. Prices are US dollars per million tokens. */
export const MODELS = {
	'claude-opus-5-6': {
		label: 'Opus 5.6: best at building',
		price: { input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 },
	},
	'claude-sonnet-5-6': {
		label: 'Sonnet 5.6: faster, half the price',
		price: { input: 2, cacheWrite: 2.5, cacheRead: 0.1, output: 10 },
	},
} as const;
export type ModelId = keyof typeof MODELS;
export const DEFAULT_MODEL: ModelId = 'claude-opus-5-6';

/** Roughly what a reply cost, in US dollars. */
export function costOf(model: ModelId, usage: Anthropic.Usage): number {
	const { price } = MODELS[model];
	return (
		(usage.input_tokens * price.input +
			(usage.cache_creation_input_tokens ?? 0) * price.cacheWrite +
			(usage.cache_read_input_tokens ?? 0) * price.cacheRead +
			usage.output_tokens * price.output) /
		1_000_000
	);
}

/** Something went wrong that the host can understand or do something about. */
export class AiError extends Error {
	constructor(
		message: string,
		/** The key was refused, so another is needed. */
		readonly badKey = false,
	) {
		super(message);
	}
}
