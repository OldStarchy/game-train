import { describeChange } from './changes';
import type { Programme } from './schema';

/**
 * A programme (or part of one) being edited, with every step back and forward. It works on
 * whole versions, not commands: unchanged parts are shared between versions,
 * and any edit, from any editor or the assistant, is undoable without its own
 * inverse. The programme can be incomplete while it's being worked on.
 */
export interface Editing<T extends Partial<Programme> = Programme> {
	present: T;
	past: readonly Step<T>[];
	future: readonly Step<T>[];
	/** The value last edited and when, so typing in one field is one step. */
	typing: { path: string; at: number } | null;
}

/** A version to go to, and the edit that going there takes back or repeats. */
export interface Step<T extends Partial<Programme> = Programme> {
	version: T;
	label: string;
}

export const MAX_STEPS_BACK = 200;
/** Edits to the same value closer together than this are one step. */
export const TYPING_PAUSE_MS = 1500;

export function startEditing<T extends Partial<Programme>>(version: T): Editing<T> {
	return { present: version, past: [], future: [], typing: null };
}

/** Make an edit. `label` says what it was, if comparing the versions wouldn't. */
export function edit<T extends Partial<Programme>>(
	e: Editing<T>,
	next: T,
	now: number,
	label?: string,
): Editing<T> {
	const change = describeChange(e.present, next);
	if (!change) return e;
	const typing =
		change.path === null || label !== undefined ? null : { path: change.path, at: now };
	const continues =
		typing !== null &&
		e.past.length > 0 &&
		e.typing?.path === typing.path &&
		now - e.typing.at < TYPING_PAUSE_MS;
	return {
		present: next,
		past: continues
			? e.past
			: [...e.past, { version: e.present, label: label ?? change.label }].slice(-MAX_STEPS_BACK),
		future: [],
		typing,
	};
}

export function undo<T extends Partial<Programme>>(e: Editing<T>): Editing<T> {
	const step = e.past.at(-1);
	if (!step) return e;
	return {
		present: step.version,
		past: e.past.slice(0, -1),
		future: [...e.future, { version: e.present, label: step.label }],
		typing: null,
	};
}

export function redo<T extends Partial<Programme>>(e: Editing<T>): Editing<T> {
	const step = e.future.at(-1);
	if (!step) return e;
	return {
		present: step.version,
		past: [...e.past, { version: e.present, label: step.label }],
		future: e.future.slice(0, -1),
		typing: null,
	};
}
