import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { watchForStall } from './stall';

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('gives up on a connection only once it has gone quiet', async () => {
	let send: ReadableStreamDefaultController<Uint8Array> | undefined;
	const body = new ReadableStream<Uint8Array>({
		start(c) {
			send = c;
		},
	});
	vi.stubGlobal('fetch', () => Promise.resolve(new Response(body, { status: 201 })));

	const stall = watchForStall(20_000);
	const response = await stall.fetch('https://example.com');
	expect(response.status).toBe(201);
	const reader = response.body?.getReader();

	await vi.advanceTimersByTimeAsync(15_000);
	send?.enqueue(new Uint8Array([7]));
	expect((await reader?.read())?.value).toEqual(new Uint8Array([7]));
	await vi.advanceTimersByTimeAsync(15_000);
	expect(stall.signal.aborted).toBe(false);
	await vi.advanceTimersByTimeAsync(5_000);
	expect(stall.signal.aborted).toBe(true);
	stall.stop();
});
