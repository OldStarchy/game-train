import { afterEach, describe, expect, it, vi } from 'vitest';
import { ownKeyProvider } from './anthropic';
import type { AiRequest } from './provider';

afterEach(() => {
	vi.unstubAllGlobals();
});

const event = (type: string, rest: object) =>
	`event: ${type}\ndata: ${JSON.stringify({ type, ...rest })}\n\n`;
const usage = { input_tokens: 1, output_tokens: 1 };
const opening = [
	event('message_start', {
		message: {
			id: 'msg_1',
			type: 'message',
			role: 'assistant',
			model: 'claude-opus-5-6',
			content: [],
			stop_reason: null,
			stop_sequence: null,
			usage,
		},
	}),
	event('content_block_start', {
		index: 0,
		content_block: { type: 'tool_use', id: 'toolu_1', name: 'put', input: {} },
	}),
	event('content_block_delta', {
		index: 0,
		delta: { type: 'input_json_delta', partial_json: '{"part":"rules","items":[{"name":"Draw"}' },
	}),
];
const ending = [
	event('content_block_delta', {
		index: 0,
		delta: { type: 'input_json_delta', partial_json: ']}' },
	}),
	event('content_block_stop', { index: 0 }),
	event('message_delta', { delta: { stop_reason: 'tool_use', stop_sequence: null }, usage }),
	event('message_stop', {}),
];

/** Reply to every request with these events, then end or break the connection. Gives what was sent. */
function reply(events: string[], broken = false) {
	const sent: unknown[] = [];
	const fetch = (_: unknown, init: RequestInit) => {
		sent.push(init.body);
		const queue = events.map((e) => new TextEncoder().encode(e));
		const body = new ReadableStream<Uint8Array>({
			pull(c) {
				const next = queue.shift();
				if (next) c.enqueue(next);
				else if (broken) c.error(new TypeError('network error'));
				else c.close();
			},
		});
		return Promise.resolve(
			new Response(body, { headers: { 'content-type': 'text/event-stream' } }),
		);
	};
	vi.stubGlobal('fetch', fetch);
	return sent;
}

const request = (o: Partial<AiRequest> = {}): AiRequest => ({
	model: 'claude-opus-5-6',
	system: 'Help.',
	tools: [{ name: 'put', input_schema: { type: 'object' } }],
	messages: [{ role: 'user', content: 'Hi' }],
	signal: new AbortController().signal,
	onText: () => undefined,
	onToolInput: () => undefined,
	...o,
});
const provider = ownKeyProvider('sk-ant-test');

describe('talking to Claude', () => {
	it('reports a tool call while it is still being written', async () => {
		const sent = reply([...opening, ...ending]);
		const heard: unknown[] = [];
		const message = await provider.send(
			request({ onToolInput: (tool, soFar) => heard.push([tool, structuredClone(soFar)]) }),
		);
		expect(message.stop_reason).toBe('tool_use');
		expect(heard).toContainEqual(['put', {}]);
		expect(heard).toContainEqual(['put', { part: 'rules', items: [{ name: 'Draw' }] }]);
		expect(sent[0]).toContain('"eager_input_streaming":true');
	});

	it('can tell a connection lost partway through a reply', async () => {
		reply(opening, true);
		await expect(provider.send(request())).rejects.toMatchObject({ problem: 'dropped' });
		reply(opening);
		await expect(provider.send(request())).rejects.toMatchObject({ problem: 'dropped' });
	});

	it('treats trouble at Anthropic partway through a reply as passing', async () => {
		const error = { type: 'overloaded_error', message: 'Overloaded' };
		reply([...opening, event('error', { error })]);
		await expect(provider.send(request())).rejects.toMatchObject({ problem: 'dropped' });
	});
});
