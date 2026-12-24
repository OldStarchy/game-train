import { z } from 'zod';
import { ColorSchema } from '../../protocol/widgetSchemas';

/**
 * Rules: Workshop-style scripts (docs/design.md, "Rules (scripting)"). A rule
 * is an event, conditions and actions, all plain data. Programmes can be
 * shared, so everything here is validated with a schema and bounded in size
 * and depth before the interpreter sees it.
 */

export const MAX_RULES = 200;
export const MAX_BLOCK = 100;
export const MAX_ARGS = 20;
/** Nested expressions and blocks, counted together. */
export const MAX_DEPTH = 24;
export const MAX_NODES_PER_RULE = 2000;

const name = z.string().min(1).max(40);
/** Rule ids: lowercase letters, digits, - and _. */
export const RuleIdSchema = z
	.string()
	.min(1)
	.max(40)
	.regex(/^[a-z0-9][a-z0-9_-]*$/, 'Rule ids are lowercase letters, digits, - and _');
const key = z
	.string()
	.max(40)
	.regex(/^[a-z0-9][a-z0-9_-]*$/, 'Keys are lowercase letters, digits, - and _');
const selector = z.string().max(300);
const pattern = z.string().max(40);

export type MathFn = '+' | '-' | '*' | '/' | '%' | 'min' | 'max';
export type CompareFn = '==' | '!=' | '<' | '<=' | '>' | '>=';

/** An expression. Its value has a type (see `catalog.ts`); slots accept the types that fit. */
export type Expr =
	| { op: 'number'; value: number }
	| { op: 'text'; value: string }
	| { op: 'bool'; value: boolean }
	| { op: 'nothing' }
	/** The player the rule is about (who buzzed, answered, joined…). */
	| { op: 'event-player' }
	/** What the event carried: the answer text, or the chosen option's text. */
	| { op: 'event-value' }
	/** The current item of a `for each` loop. */
	| { op: 'item'; name: string }
	/** The game itself, as a subject for game-wide data. */
	| { op: 'game' }
	/** A tag by name, e.g. `team::red`. */
	| { op: 'tag'; name: Expr }
	/** A subject's data (game, player or tag). */
	| { op: 'get'; of: Expr; key: string }
	| { op: 'math'; fn: MathFn; a: Expr; b: Expr }
	| { op: 'compare'; fn: CompareFn; a: Expr; b: Expr }
	| { op: 'and'; of: Expr[] }
	| { op: 'or'; of: Expr[] }
	| { op: 'not'; of: Expr }
	/** Whether a player (or tag) carries a tag, directly or through another tag. */
	| { op: 'has-tag'; of: Expr; tag: Expr }
	/** Whether a player matches a selector like `team::red & !captain`. */
	| { op: 'matches'; of: Expr; selector: string }
	/** Players matching a selector (empty: everyone). */
	| { op: 'players'; selector: string }
	/** Tags matching a pattern like `team::*`. */
	| { op: 'tags'; pattern: string }
	/** Players carrying a tag. */
	| { op: 'members'; of: Expr }
	/** A player's tag in a scope (their team), or nothing. */
	| { op: 'tag-in'; of: Expr; scope: string }
	| { op: 'count'; of: Expr }
	| { op: 'sum'; of: Expr; key: string }
	/** The item of a list with the highest (or lowest) value of a data key. */
	| { op: 'top'; of: Expr; key: string; lowest: boolean }
	| { op: 'random-item'; of: Expr }
	/** The rows of one of the programme's tables. */
	| { op: 'rows'; table: string }
	/** The items of a list for which `where` is true, with each in turn as loop item `as`. */
	| { op: 'filter'; of: Expr; as: string; where: Expr }
	/** A list ordered by a data key, highest first unless `lowest`. */
	| { op: 'sort'; of: Expr; key: string; lowest: boolean }
	/** The different values a data key has across a list, in order of appearance. */
	| { op: 'distinct'; of: Expr; key: string }
	/** The nth item of a list, counting from 1. */
	| { op: 'item-at'; of: Expr; index: Expr }
	| { op: 'either'; cond: Expr; then: Expr; else: Expr }
	/** Whether an answer matches an accepted one, forgiving case, punctuation and accents. */
	| { op: 'is-answer'; given: Expr; accepted: Expr }
	| { op: 'random-number'; min: Expr; max: Expr }
	/** A player's name, a tag's name (the value part, for scoped tags) or text. */
	| { op: 'name'; of: Expr }
	| { op: 'join'; of: Expr[] };

export const ExprSchema: z.ZodType<Expr> = z.lazy(() =>
	z.discriminatedUnion('op', [
		z.object({ op: z.literal('number'), value: z.number() }),
		z.object({ op: z.literal('text'), value: z.string().max(500) }),
		z.object({ op: z.literal('bool'), value: z.boolean() }),
		z.object({ op: z.literal('nothing') }),
		z.object({ op: z.literal('event-player') }),
		z.object({ op: z.literal('event-value') }),
		z.object({ op: z.literal('item'), name }),
		z.object({ op: z.literal('game') }),
		z.object({ op: z.literal('tag'), name: ExprSchema }),
		z.object({ op: z.literal('get'), of: ExprSchema, key }),
		z.object({
			op: z.literal('math'),
			fn: z.enum(['+', '-', '*', '/', '%', 'min', 'max']),
			a: ExprSchema,
			b: ExprSchema,
		}),
		z.object({
			op: z.literal('compare'),
			fn: z.enum(['==', '!=', '<', '<=', '>', '>=']),
			a: ExprSchema,
			b: ExprSchema,
		}),
		z.object({ op: z.literal('and'), of: z.array(ExprSchema).max(MAX_ARGS) }),
		z.object({ op: z.literal('or'), of: z.array(ExprSchema).max(MAX_ARGS) }),
		z.object({ op: z.literal('not'), of: ExprSchema }),
		z.object({ op: z.literal('has-tag'), of: ExprSchema, tag: ExprSchema }),
		z.object({ op: z.literal('matches'), of: ExprSchema, selector }),
		z.object({ op: z.literal('players'), selector }),
		z.object({ op: z.literal('tags'), pattern }),
		z.object({ op: z.literal('members'), of: ExprSchema }),
		z.object({ op: z.literal('tag-in'), of: ExprSchema, scope: name }),
		z.object({ op: z.literal('count'), of: ExprSchema }),
		z.object({ op: z.literal('sum'), of: ExprSchema, key }),
		z.object({ op: z.literal('top'), of: ExprSchema, key, lowest: z.boolean() }),
		z.object({ op: z.literal('random-item'), of: ExprSchema }),
		z.object({ op: z.literal('rows'), table: z.string().max(40) }),
		z.object({ op: z.literal('filter'), of: ExprSchema, as: name, where: ExprSchema }),
		z.object({ op: z.literal('sort'), of: ExprSchema, key, lowest: z.boolean() }),
		z.object({ op: z.literal('distinct'), of: ExprSchema, key }),
		z.object({ op: z.literal('item-at'), of: ExprSchema, index: ExprSchema }),
		z.object({ op: z.literal('either'), cond: ExprSchema, then: ExprSchema, else: ExprSchema }),
		z.object({ op: z.literal('is-answer'), given: ExprSchema, accepted: ExprSchema }),
		z.object({ op: z.literal('random-number'), min: ExprSchema, max: ExprSchema }),
		z.object({ op: z.literal('name'), of: ExprSchema }),
		z.object({ op: z.literal('join'), of: z.array(ExprSchema).max(MAX_ARGS) }),
	]),
);

/** A widget whose text comes from expressions, built when the action runs. */
export type ScriptWidget =
	| { kind: 'text'; title: Expr | null; body: Expr }
	| { kind: 'buzzer'; label: Expr | null }
	| { kind: 'text-input'; prompt: Expr; maxLength: number }
	| { kind: 'choice'; prompt: Expr; options: Expr[] }
	| { kind: 'flash'; color: z.infer<typeof ColorSchema> }
	| { kind: 'number-input'; prompt: Expr; unit: Expr | null }
	| { kind: 'drawing'; prompt: Expr }
	/** A drawing someone made. */
	| { kind: 'picture'; picture: Expr; caption: Expr | null }
	/** One of the programme's custom widgets, by id. */
	| { kind: 'custom'; widget: string };

export const ScriptWidgetSchema: z.ZodType<ScriptWidget> = z.discriminatedUnion('kind', [
	z.object({ kind: z.literal('text'), title: ExprSchema.nullable(), body: ExprSchema }),
	z.object({ kind: z.literal('buzzer'), label: ExprSchema.nullable() }),
	z.object({
		kind: z.literal('text-input'),
		prompt: ExprSchema,
		maxLength: z.number().int().min(1).max(280),
	}),
	z.object({ kind: z.literal('choice'), prompt: ExprSchema, options: z.array(ExprSchema).max(8) }),
	z.object({ kind: z.literal('flash'), color: ColorSchema }),
	z.object({ kind: z.literal('number-input'), prompt: ExprSchema, unit: ExprSchema.nullable() }),
	z.object({ kind: z.literal('drawing'), prompt: ExprSchema }),
	z.object({ kind: z.literal('picture'), picture: ExprSchema, caption: ExprSchema.nullable() }),
	z.object({ kind: z.literal('custom'), widget: key }),
]);

/** Who a shown prompt is for. */
export type ScriptTargets =
	| { kind: 'everyone' }
	/** The shared screens (a TV), not players' phones. */
	| { kind: 'screens' }
	| { kind: 'selector'; selector: string }
	/** A player, or a list of players. */
	| { kind: 'players'; of: Expr };

export const ScriptTargetsSchema: z.ZodType<ScriptTargets> = z.discriminatedUnion('kind', [
	z.object({ kind: z.literal('everyone') }),
	z.object({ kind: z.literal('screens') }),
	z.object({ kind: z.literal('selector'), selector }),
	z.object({ kind: z.literal('players'), of: ExprSchema }),
]);

export type Action =
	/** Set a data key on a subject (game, player or tag). */
	| { do: 'set'; of: Expr; key: string; value: Expr }
	/** Add to a number in a subject's data (points, lives). */
	| { do: 'add'; of: Expr; key: string; amount: Expr }
	| { do: 'give-tag'; to: Expr; tag: Expr }
	| { do: 'remove-tag'; from: Expr; tag: Expr }
	/** Give a player a scoped tag, removing their others in that scope. */
	| { do: 'move-to'; player: Expr; tag: Expr }
	/** Share players out between the tags matching a pattern, at random, as evenly as possible. */
	| { do: 'deal'; players: Expr; into: string }
	/** Show a prompt now, or add it to the next scene. */
	| { do: 'show'; widget: ScriptWidget; to: ScriptTargets; stage: boolean }
	| { do: 'publish' }
	| { do: 'clear-screens' }
	| { do: 'lock-answers' }
	/** Re-open buzzers, keeping out whoever just buzzed. */
	| { do: 'rearm-buzzers' }
	/** Write a line in the game's history, for the recap. `secret`: it's a reveal. */
	| { do: 'record'; text: Expr; picture: Expr | null; style: 'note' | 'heading'; secret: boolean }
	/** Show everyone the recap, or go back to the game. */
	| { do: 'recap'; show: boolean }
	| { do: 'wait'; seconds: Expr }
	| { do: 'if'; cond: Expr; then: Action[]; else: Action[] }
	| { do: 'for-each'; in: Expr; as: string; body: Action[] }
	| { do: 'while'; cond: Expr; body: Action[] }
	| { do: 'abort' }
	/** Run another rule's actions here, like a subroutine. */
	| { do: 'call'; rule: string }
	| { do: 'log'; message: Expr };

export const ActionSchema: z.ZodType<Action> = z.lazy(() => {
	const block = z.array(ActionSchema).max(MAX_BLOCK);
	return z.discriminatedUnion('do', [
		z.object({ do: z.literal('set'), of: ExprSchema, key, value: ExprSchema }),
		z.object({ do: z.literal('add'), of: ExprSchema, key, amount: ExprSchema }),
		z.object({ do: z.literal('give-tag'), to: ExprSchema, tag: ExprSchema }),
		z.object({ do: z.literal('remove-tag'), from: ExprSchema, tag: ExprSchema }),
		z.object({ do: z.literal('move-to'), player: ExprSchema, tag: ExprSchema }),
		z.object({ do: z.literal('deal'), players: ExprSchema, into: pattern }),
		z.object({
			do: z.literal('show'),
			widget: ScriptWidgetSchema,
			to: ScriptTargetsSchema,
			stage: z.boolean(),
		}),
		z.object({ do: z.literal('publish') }),
		z.object({ do: z.literal('clear-screens') }),
		z.object({ do: z.literal('lock-answers') }),
		z.object({ do: z.literal('rearm-buzzers') }),
		z.object({
			do: z.literal('record'),
			text: ExprSchema,
			picture: ExprSchema.nullable(),
			style: z.enum(['note', 'heading']),
			secret: z.boolean(),
		}),
		z.object({ do: z.literal('recap'), show: z.boolean() }),
		z.object({ do: z.literal('wait'), seconds: ExprSchema }),
		z.object({ do: z.literal('if'), cond: ExprSchema, then: block, else: block }),
		z.object({ do: z.literal('for-each'), in: ExprSchema, as: name, body: block }),
		z.object({ do: z.literal('while'), cond: ExprSchema, body: block }),
		z.object({ do: z.literal('abort') }),
		z.object({ do: z.literal('call'), rule: RuleIdSchema }),
		z.object({ do: z.literal('log'), message: ExprSchema }),
	]);
});

export type RuleEvent =
	| { on: 'button'; label: string }
	| { on: 'ongoing' }
	| { on: 'ongoing-each-player' }
	| { on: 'joined' }
	| { on: 'left' }
	| { on: 'buzzed' }
	| { on: 'answered' }
	/** A button or field called `name` in a custom widget was used, by a player or the host. */
	| { on: 'control'; name: string }
	/** Only runs when another rule calls it. */
	| { on: 'subroutine' };

export const RuleEventSchema: z.ZodType<RuleEvent> = z.discriminatedUnion('on', [
	z.object({ on: z.literal('button'), label: z.string().min(1).max(40) }),
	z.object({ on: z.literal('ongoing') }),
	z.object({ on: z.literal('ongoing-each-player') }),
	z.object({ on: z.literal('joined') }),
	z.object({ on: z.literal('left') }),
	z.object({ on: z.literal('buzzed') }),
	z.object({ on: z.literal('answered') }),
	z.object({ on: z.literal('control'), name: key }),
	z.object({ on: z.literal('subroutine') }),
]);

export interface Rule {
	id: string;
	name: string;
	enabled: boolean;
	event: RuleEvent;
	conditions: Expr[];
	actions: Action[];
}

/** How deep and how big a value nested inside a rule is. */
export function measure(value: unknown, depth = 0): { depth: number; nodes: number } {
	if (Array.isArray(value)) {
		let out = { depth, nodes: 0 };
		for (const v of value) {
			const m = measure(v, depth);
			out = { depth: Math.max(out.depth, m.depth), nodes: out.nodes + m.nodes };
		}
		return out;
	}
	if (typeof value === 'object' && value !== null) {
		let out = { depth: depth + 1, nodes: 1 };
		for (const v of Object.values(value)) {
			const m = measure(v, depth + 1);
			out = { depth: Math.max(out.depth, m.depth), nodes: out.nodes + m.nodes };
		}
		return out;
	}
	return { depth, nodes: 0 };
}

export const RuleSchema: z.ZodType<Rule> = z
	.object({
		id: RuleIdSchema,
		name: z.string().min(1).max(80),
		enabled: z.boolean(),
		event: RuleEventSchema,
		conditions: z.array(ExprSchema).max(MAX_ARGS),
		actions: z.array(ActionSchema).max(MAX_BLOCK),
	})
	.superRefine((rule, ctx) => {
		const { depth, nodes } = measure(rule);
		// The rule object itself is one level.
		if (depth > MAX_DEPTH + 1)
			ctx.addIssue({ code: 'custom', message: 'Rule is nested too deeply' });
		if (nodes > MAX_NODES_PER_RULE) ctx.addIssue({ code: 'custom', message: 'Rule is too big' });
	});

export const RulesSchema = z
	.array(RuleSchema)
	.max(MAX_RULES)
	.superRefine((rules, ctx) => {
		const ids = new Set<string>();
		for (const r of rules) {
			if (ids.has(r.id)) ctx.addIssue({ code: 'custom', message: `Two rules have the id ${r.id}` });
			ids.add(r.id);
		}
	});
