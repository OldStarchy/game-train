import { useEffect, useRef, useState } from 'react';

/** Draft status of an answer, reported so the host can see who's still writing. */
export interface TypingStatus {
	active: boolean;
	unsent: boolean;
}

/** Stop counting as "typing" after this long without a key press. */
const IDLE_MS = 3000;
/** While typing, repeat the status this often so the host doesn't time it out. */
const REPEAT_MS = 2500;

/**
 * Reports draft status when it changes, repeats it while typing, and marks
 * typing as stopped once the player goes idle.
 */
export function useTypingReporter(onTyping: ((status: TypingStatus) => void) | undefined) {
	const last = useRef<TypingStatus & { at: number }>({ active: false, unsent: false, at: 0 });
	const idle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

	// Keep the latest callback without recreating the reporter.
	const onTypingRef = useRef(onTyping);
	useEffect(() => {
		onTypingRef.current = onTyping;
	});

	useEffect(
		() => () => {
			clearTimeout(idle.current);
		},
		[],
	);

	const [reporter] = useState(() => {
		const report = (active: boolean, unsent: boolean) => {
			const prev = last.current;
			const now = Date.now();
			const repeat = active && now - prev.at >= REPEAT_MS;
			if (prev.active === active && prev.unsent === unsent && !repeat) return;
			last.current = { active, unsent, at: now };
			onTypingRef.current?.({ active, unsent });
		};
		return {
			/** `draft` and `submitted` are trimmed; `keyPressed` is false when sending. */
			update(draft: string, submitted: string | null, keyPressed: boolean) {
				const unsent = draft !== '' && draft !== submitted;
				clearTimeout(idle.current);
				report(keyPressed, unsent);
				if (keyPressed) {
					idle.current = setTimeout(() => {
						report(false, unsent);
					}, IDLE_MS);
				}
			},
		};
	});

	return reporter;
}
