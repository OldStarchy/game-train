import { describeChange } from './changes';
import type { Programme } from './schema';

/**
 * A programme being edited, with every step back and forward. It works on
 * whole versions, not commands: unchanged parts are shared between versions,
 * and any edit, from any editor or the assistant, is undoable without its own
 * inverse. The programme can be incomplete while it's being worked on.
 */
export interface Editing {
	present: Programme;
	past: readonly Step[];
	future: readonly Step[];
	/** The value last edited and when, so typing in one field is one step. */
	typing: { path: string; at: number } | null;
}

/** A version to go to, and the edit that going there takes back or repeats. */
export interface Step {
	programme: Programme;
	label: string;
}

export const MAX_STEPS_BACK = 200;
/** Edits to the same value closer together than this are one step. */
export const TYPING_PAUSE_MS = 1500;

export function startEditing(programme: Programme): Editing {
	return { present: programme, past: [], future: [], typing: null };
}

/** Make an edit. `label` says what it was, if comparing the versions wouldn't. */
export function edit(e: Editing, next: Programme, now: number, label?: string): Editing {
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
			: [...e.past, { programme: e.present, label: label ?? change.label }].slice(-MAX_STEPS_BACK),
		future: [],
		typing,
	};
}

export function undo(e: Editing): Editing {
	const step = e.past.at(-1);
	if (!step) return e;
	return {
		present: step.programme,
		past: e.past.slice(0, -1),
		future: [...e.future, { programme: e.present, label: step.label }],
		typing: null,
	};
}

export function redo(e: Editing): Editing {
	const step = e.future.at(-1);
	if (!step) return e;
	return {
		present: step.programme,
		past: [...e.past, { programme: e.present, label: step.label }],
		future: e.future.slice(0, -1),
		typing: null,
	};
}
