/**
 * Wait until it's worth trying a dropped connection again: the page is in
 * front (phones cut off pages that aren't), the device is online, and a moment
 * has passed, longer after each attempt. Rejects if `signal` aborts.
 */
export async function untilReconnected(attempt: number, signal: AbortSignal): Promise<void> {
	await until(document, 'visibilitychange', () => document.visibilityState === 'visible', signal);
	await until(window, 'online', () => navigator.onLine, signal);
	await new Promise<void>((resolve, reject) => {
		const timer = setTimeout(resolve, 1000 * 2 ** (attempt - 1));
		signal.addEventListener(
			'abort',
			() => {
				clearTimeout(timer);
				reject(stopped());
			},
			{ once: true },
		);
	});
}

const stopped = () => new DOMException('Stopped', 'AbortError');

function until(
	target: EventTarget,
	event: string,
	ready: () => boolean,
	signal: AbortSignal,
): Promise<void> {
	if (signal.aborted) return Promise.reject(stopped());
	if (ready()) return Promise.resolve();
	return new Promise((resolve, reject) => {
		const done = new AbortController();
		target.addEventListener(
			event,
			() => {
				if (!ready()) return;
				done.abort();
				resolve();
			},
			{ signal: done.signal },
		);
		signal.addEventListener(
			'abort',
			() => {
				done.abort();
				reject(stopped());
			},
			{ signal: done.signal },
		);
	});
}
