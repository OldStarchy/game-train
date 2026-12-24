import { assertNever } from '../../lib/assertNever';
import type { Action, Expr, Rule, RuleEvent, ScriptTargets, ScriptWidget } from './schema';

/**
 * Rules read back as pseudo-code: "If count(team::*) > 0". Expressions are
 * written out in full, except that an "if … then … else" inside another
 * expression is shortened to its outcomes. Actions that hold other actions
 * describe only themselves.
 */

/** How to refer to things the expressions only know by id. */
export interface Names {
	/** Who "event player" is here: the player a rule is about, or a widget's viewer. */
	me: string;
	rules: readonly { id: string; name: string }[];
	tables: readonly { id: string; name: string }[];
	widgets: readonly { id: string; name: string }[];
}

export const NO_NAMES: Names = { me: 'player', rules: [], tables: [], widgets: [] };

const nameIn = (list: readonly { id: string; name: string }[], id: string) =>
	list.find((x) => x.id === id)?.name ?? (id === '' ? '?' : id);

const COMPARE = { '==': 'is', '!=': 'is not', '<': '<', '<=': '≤', '>': '>', '>=': '≥' } as const;
const MATHS = { '+': '+', '-': '−', '*': '×', '/': '÷', '%': 'mod' } as const;

/** Whether an expression reads as several words, so needs brackets inside another. */
function isPhrase(e: Expr): boolean {
	switch (e.op) {
		case 'math':
			return e.fn !== 'min' && e.fn !== 'max';
		case 'and':
		case 'or':
		case 'join':
			return e.of.length > 1;
		case 'compare':
		case 'not':
		case 'has-tag':
		case 'matches':
		case 'either':
		case 'filter':
		case 'sort':
		case 'distinct':
		case 'top':
		case 'item-at':
		case 'random-item':
		case 'random-number':
		case 'tag-in':
		case 'is-answer':
			return true;
		case 'players':
			return e.selector.trim() !== '';
		case 'number':
		case 'text':
		case 'bool':
		case 'nothing':
		case 'event-player':
		case 'event-value':
		case 'item':
		case 'game':
		case 'tag':
		case 'get':
		case 'tags':
		case 'members':
		case 'count':
		case 'sum':
		case 'rows':
		case 'name':
			return false;
		default:
			return assertNever(e);
	}
}

/** What could swallow a following "and" or "or", or be split by one before it. */
const LOOSE: ReadonlySet<Expr['op']> = new Set(['and', 'or', 'not', 'either', 'filter']);

export function describeExpr(expr: Expr, names: Names = NO_NAMES): string {
	/** Inside another expression, where nothing else marks where it ends. */
	const part = (e: Expr): string => (isPhrase(e) ? `(${inner(e)})` : inner(e));
	/** Inside brackets, or last in the phrase. */
	const inner = (e: Expr): string =>
		e.op === 'either' ? `${side(e.then)} or ${side(e.else)}` : write(e);
	/** Beside an "and" or "or": only what has one of its own could be misread. */
	const side = (e: Expr): string => (LOOSE.has(e.op) ? part(e) : inner(e));
	const list = (items: readonly Expr[], word: string, none: string) =>
		items.length === 0
			? none
			: items.length === 1
				? items.map(inner).join('')
				: items.map((x) => (word === ' + ' ? part(x) : side(x))).join(word);

	function write(e: Expr): string {
		switch (e.op) {
			case 'number':
			case 'bool':
				return String(e.value);
			case 'text':
				return `"${e.value}"`;
			case 'nothing':
				return 'nothing';
			case 'event-player':
				return names.me;
			case 'event-value':
				return 'event value';
			case 'item':
				return e.name;
			case 'game':
				return 'game';
			case 'tag':
				return e.name.op === 'text' ? e.name.value || '?' : `tag(${inner(e.name)})`;
			case 'get':
				return `${part(e.of)}.${e.key || '?'}`;
			case 'math':
				return e.fn === 'min' || e.fn === 'max'
					? `${e.fn}(${inner(e.a)}, ${inner(e.b)})`
					: `${part(e.a)} ${MATHS[e.fn]} ${part(e.b)}`;
			case 'compare':
				return `${part(e.a)} ${COMPARE[e.fn]} ${part(e.b)}`;
			case 'and':
				return list(e.of, ' and ', 'true');
			case 'or':
				return list(e.of, ' or ', 'false');
			case 'not':
				return `not ${part(e.of)}`;
			case 'has-tag':
				return `${part(e.of)} has ${part(e.tag)}`;
			case 'matches':
				return `${part(e.of)} matches ${e.selector.trim() || '?'}`;
			case 'players':
				return e.selector.trim() === '' ? 'players' : `players matching ${e.selector.trim()}`;
			case 'tags':
				return e.pattern.trim() || 'all tags';
			case 'members':
				return `members(${inner(e.of)})`;
			case 'tag-in':
				return `${e.scope} of ${part(e.of)}`;
			case 'count':
				return `count(${inner(e.of)})`;
			case 'sum':
				return `sum(${e.key || '?'} of ${inner(e.of)})`;
			case 'top':
				return `${e.lowest ? 'lowest' : 'highest'} ${e.key || '?'} in ${part(e.of)}`;
			case 'random-item':
				return `random item of ${part(e.of)}`;
			case 'random-number':
				return `random number from ${part(e.min)} to ${part(e.max)}`;
			case 'rows':
				return `rows(${nameIn(names.tables, e.table)})`;
			case 'filter':
				return `${part(e.of)} where ${inner(e.where)}`;
			case 'sort':
				return `sorted list of ${part(e.of)} by ${e.key || '?'}, ${e.lowest ? 'lowest' : 'highest'} first`;
			case 'distinct':
				return `different ${e.key || '?'} values in ${part(e.of)}`;
			case 'item-at':
				return `item ${part(e.index)} of ${part(e.of)}`;
			case 'either':
				return `if ${inner(e.cond)} then ${part(e.then)} else ${part(e.else)}`;
			case 'is-answer':
				return `${part(e.given)} matches answer ${part(e.accepted)}`;
			case 'name':
				return `name(${inner(e.of)})`;
			case 'join':
				return list(e.of, ' + ', '""');
			default:
				return assertNever(e);
		}
	}
	return write(expr);
}

export function describeTargets(targets: ScriptTargets, names: Names = NO_NAMES): string {
	switch (targets.kind) {
		case 'everyone':
			return 'everyone';
		case 'screens':
			return 'the shared screen';
		case 'selector':
			return `players matching ${targets.selector.trim() || '?'}`;
		case 'players':
			return describeExpr(targets.of, names);
		default:
			return assertNever(targets);
	}
}

function describeWidget(widget: ScriptWidget, names: Names): string {
	const say = (e: Expr) => describeExpr(e, names);
	switch (widget.kind) {
		case 'text':
			return `message ${widget.title === null ? '' : `${say(widget.title)}: `}${say(widget.body)}`;
		case 'buzzer':
			return widget.label === null ? 'buzzer' : `buzzer ${say(widget.label)}`;
		case 'text-input':
			return `answer box ${say(widget.prompt)}`;
		case 'number-input':
			return `number box ${say(widget.prompt)}${widget.unit === null ? '' : ` in ${say(widget.unit)}`}`;
		case 'choice':
			return `choice ${say(widget.prompt)}: ${widget.options.map(say).join(', ')}`;
		case 'flash':
			return `${widget.color} screen`;
		case 'drawing':
			return `drawing pad ${say(widget.prompt)}`;
		case 'picture':
			return `drawing ${say(widget.picture)}${widget.caption === null ? '' : ` captioned ${say(widget.caption)}`}`;
		case 'custom':
			return `widget ${nameIn(names.widgets, widget.widget)}`;
		default:
			return assertNever(widget);
	}
}

export function describeAction(action: Action, names: Names = NO_NAMES): string {
	const say = (e: Expr) => describeExpr(e, names);
	const of = (e: Expr, key: string) => describeExpr({ op: 'get', of: e, key }, names);
	switch (action.do) {
		case 'set':
			return `Set ${of(action.of, action.key)} to ${say(action.value)}`;
		case 'add':
			return `Add ${say(action.amount)} to ${of(action.of, action.key)}`;
		case 'give-tag':
			return `Give ${say(action.tag)} to ${say(action.to)}`;
		case 'remove-tag':
			return `Remove ${say(action.tag)} from ${say(action.from)}`;
		case 'move-to':
			return `Move ${say(action.player)} to ${say(action.tag)}`;
		case 'deal':
			return `Deal ${say(action.players)} into ${action.into.trim() || '?'}`;
		case 'show':
			return `${action.stage ? 'Add to the next scene' : 'Show'} ${describeWidget(action.widget, names)} to ${describeTargets(action.to, names)}`;
		case 'publish':
			return 'Publish the next scene';
		case 'clear-screens':
			return 'Clear screens';
		case 'lock-answers':
			return 'Lock answers';
		case 'rearm-buzzers':
			return 'Re-open buzzers';
		case 'record':
			return `Write ${action.secret ? 'secret ' : ''}${action.style === 'heading' ? 'heading' : 'line'} ${say(action.text)}${action.picture === null ? '' : ` with drawing ${say(action.picture)}`} in the history`;
		case 'recap':
			return action.show ? 'Show everyone the recap' : 'Put the recap away';
		case 'wait':
			return `Wait ${say(action.seconds)} seconds`;
		case 'if':
			return `If ${say(action.cond)}`;
		case 'for-each':
			return `For each ${action.as} in ${say(action.in)}`;
		case 'while':
			return `While ${say(action.cond)}`;
		case 'abort':
			return 'Stop this rule';
		case 'call':
			return `Run rule ${nameIn(names.rules, action.rule)}`;
		case 'log':
			return `Log ${say(action.message)}`;
		default:
			return assertNever(action);
	}
}

export function describeEvent(event: RuleEvent): string {
	switch (event.on) {
		case 'button':
			return `When the host presses "${event.label}"`;
		case 'control':
			return `When "${event.name}" is used in a widget`;
		case 'ongoing':
			return 'Whenever it becomes true that';
		case 'ongoing-each-player':
			return 'Whenever it becomes true for a player that';
		case 'joined':
			return 'When a player joins';
		case 'left':
			return 'When a player leaves';
		case 'buzzed':
			return 'When a player buzzes in first';
		case 'answered':
			return 'When a player answers';
		case 'subroutine':
			return 'When another rule runs this';
		default:
			return assertNever(event);
	}
}

/** What sets a rule off: its event and conditions, not what it does. */
export function describeRule(rule: Rule, names: Names = NO_NAMES): string {
	const event = describeEvent(rule.event);
	const conditions = describeExpr({ op: 'and', of: rule.conditions }, names);
	if (rule.event.on === 'ongoing' || rule.event.on === 'ongoing-each-player')
		return `${event} ${conditions}`;
	return rule.conditions.length === 0 ? event : `${event}, if ${conditions}`;
}
