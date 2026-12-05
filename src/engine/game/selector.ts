import { TagPatternSchema, matchesPattern, type TagName } from './tags';

/**
 * Selectors: small boolean expressions over a subject's tags.
 *
 *   team::red        holds the tag
 *   team::*          holds any tag in the scope
 *   @<player-id>     is that player
 *   !a   a & b   a | b   ( … )        (! binds tightest, then &, then |)
 *
 * Parsed into a tree and evaluated; never executed as code.
 */

export type SelectorNode =
	| { op: 'tag'; pattern: string }
	| { op: 'player'; id: string }
	| { op: 'not'; arg: SelectorNode }
	| { op: 'and' | 'or'; args: SelectorNode[] };

export class SelectorError extends Error {
	override name = 'SelectorError';
}

const MAX_LENGTH = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Token = { kind: 'op'; value: '!' | '&' | '|' | '(' | ')' } | { kind: 'word'; value: string };

function tokenize(source: string): Token[] {
	const tokens: Token[] = [];
	let i = 0;
	while (i < source.length) {
		const c = source.charAt(i);
		if (/\s/.test(c)) {
			i++;
		} else if (c === '!' || c === '&' || c === '|' || c === '(' || c === ')') {
			tokens.push({ kind: 'op', value: c });
			i++;
		} else {
			const m = /^[@a-z0-9:*-]+/.exec(source.slice(i));
			if (!m) throw new SelectorError(`Unexpected "${c}"`);
			tokens.push({ kind: 'word', value: m[0] });
			i += m[0].length;
		}
	}
	return tokens;
}

export function parseSelector(source: string): SelectorNode {
	if (source.length > MAX_LENGTH) throw new SelectorError('Selector is too long');
	const tokens = tokenize(source);
	let pos = 0;
	const peek = () => tokens[pos];
	const isOp = (v: string) => {
		const t = peek();
		return t?.kind === 'op' && t.value === v;
	};

	function parseOr(): SelectorNode {
		const args = [parseAnd()];
		while (isOp('|')) {
			pos++;
			args.push(parseAnd());
		}
		return args.length === 1 && args[0] ? args[0] : { op: 'or', args };
	}
	function parseAnd(): SelectorNode {
		const args = [parseUnary()];
		while (isOp('&')) {
			pos++;
			args.push(parseUnary());
		}
		return args.length === 1 && args[0] ? args[0] : { op: 'and', args };
	}
	function parseUnary(): SelectorNode {
		if (isOp('!')) {
			pos++;
			return { op: 'not', arg: parseUnary() };
		}
		if (isOp('(')) {
			pos++;
			const inner = parseOr();
			if (!isOp(')')) throw new SelectorError('Missing ")"');
			pos++;
			return inner;
		}
		const t = peek();
		if (t?.kind !== 'word')
			throw new SelectorError(t ? `Unexpected "${t.value}"` : 'Selector is incomplete');
		pos++;
		if (t.value.startsWith('@')) {
			const id = t.value.slice(1);
			if (!UUID.test(id)) throw new SelectorError(`"${t.value}" isn't a player`);
			return { op: 'player', id };
		}
		if (!TagPatternSchema.safeParse(t.value).success)
			throw new SelectorError(`"${t.value}" isn't a tag`);
		return { op: 'tag', pattern: t.value };
	}

	if (tokens.length === 0) throw new SelectorError('Selector is empty');
	const node = parseOr();
	const extra = peek();
	if (extra) throw new SelectorError(`Unexpected "${extra.value}"`);
	return node;
}

/** The parse error message, or null if the selector is valid. */
export function selectorError(source: string): string | null {
	try {
		parseSelector(source);
		return null;
	} catch (e) {
		return e instanceof SelectorError ? e.message : 'Invalid selector';
	}
}

export interface SelectorSubject {
	/** The subject's tags (effective, or as visible to the viewer). */
	tags: ReadonlySet<TagName>;
	/** Set for players. */
	playerId?: string;
}

export function evaluateSelector(node: SelectorNode, subject: SelectorSubject): boolean {
	switch (node.op) {
		case 'tag':
			for (const t of subject.tags) if (matchesPattern(t, node.pattern)) return true;
			return false;
		case 'player':
			return subject.playerId === node.id;
		case 'not':
			return !evaluateSelector(node.arg, subject);
		case 'and':
			return node.args.every((a) => evaluateSelector(a, subject));
		case 'or':
			return node.args.some((a) => evaluateSelector(a, subject));
	}
}

const cache = new Map<string, SelectorNode | SelectorError>();

/** Parse (cached) and evaluate. An invalid selector matches nothing. */
export function matchesSelector(source: string, subject: SelectorSubject): boolean {
	let parsed = cache.get(source);
	if (!parsed) {
		try {
			parsed = parseSelector(source);
		} catch (e) {
			parsed = e instanceof SelectorError ? e : new SelectorError('Invalid selector');
		}
		if (cache.size > 500) cache.clear();
		cache.set(source, parsed);
	}
	return parsed instanceof SelectorError ? false : evaluateSelector(parsed, subject);
}
