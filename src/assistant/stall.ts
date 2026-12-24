/** Longest silence before a connection counts as dead. A live one is sent something far more often. */
const SILENCE = 90_000;
const TICK = 5_000;

/**
 * Notices a connection that has died without an error, as can happen when a
 * phone suspends the page. Silence is counted in ticks, which stop while the
 * page is suspended, so time spent there isn't held against the connection.
 */
export function watchForStall(silence = SILENCE) {
	const controller = new AbortController();
	let quiet = 0;
	const timer = setInterval(() => {
		quiet += TICK;
		if (quiet >= silence) controller.abort();
	}, TICK);
	const heard = () => {
		quiet = 0;
	};

	return {
		/** Aborts when the connection has gone quiet for too long. */
		signal: controller.signal,
		/** `fetch`, listening to everything that arrives. */
		fetch: async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
			const response = await fetch(input, init);
			heard();
			if (!response.body) return response;
			const listened = response.body.pipeThrough(
				new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
					transform(chunk, out) {
						heard();
						out.enqueue(chunk);
					},
				}),
			);
			return new Response(listened, response);
		},
		stop: () => {
			clearInterval(timer);
		},
	};
}
