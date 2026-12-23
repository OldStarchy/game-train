import type { UserId } from '../../protocol/topics';
import type { DataValue } from '../game/state';
import type { Value } from './evaluate';
import type { Expr, Rule } from './schema';

/** Rules and their running threads, as saved in game state. Plain data. */

export type Branch = 'then' | 'else' | 'body';

/** Where a thread is in one block of actions. */
export interface Frame {
	/** The rule whose actions these are (a called rule, for subroutines). */
	rule: string;
	/** From the rule's actions down to this block: action index, branch, … */
	path: readonly (number | Branch)[];
	/** The next action to run. */
	index: number;
	loop?:
		{ kind: 'for'; as: string; items: readonly Value[]; i: number } | { kind: 'while'; cond: Expr };
}

export interface Thread {
	id: number;
	/** The rule that started it. */
	rule: string;
	eventPlayer: UserId | null;
	eventValue: DataValue;
	items: Readonly<Record<string, Value>>;
	stack: readonly Frame[];
	/** Set while waiting: the host-clock time to resume. */
	wakeAt: number | null;
}

export interface LogEntry {
	at: number;
	rule: string;
	level: 'info' | 'error';
	message: string;
}

export interface ScriptState {
	rules: readonly Rule[];
	threads: readonly Thread[];
	nextThreadId: number;
	/** Last result of each ongoing rule's conditions, by rule id (and player). */
	ongoing: Readonly<Record<string, boolean>>;
	log: readonly LogEntry[];
}

export function initialScriptState(rules: readonly Rule[] = []): ScriptState {
	return { rules, threads: [], nextThreadId: 1, ongoing: {}, log: [] };
}
