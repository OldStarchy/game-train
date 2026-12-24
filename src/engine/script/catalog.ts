import { COLORS } from '../../protocol/widgetSchemas';
import type { Action, Expr, RuleEvent, ScriptTargets, ScriptWidget } from './schema';

/**
 * What the rules editor offers, as data: each expression, action and event
 * with its label, its fields and the types its slots accept. The editor is
 * generic over this, like the Workshop's dropdowns: a slot only offers the
 * expressions whose type fits it.
 */

/** The type of value an expression gives. `any` can be anything (data, loop items). */
export type ValueType = 'number' | 'text' | 'bool' | 'player' | 'tag' | 'game' | 'list' | 'any';

/** What a slot accepts. `subject`: a player, tag or the game (something with data). */
export type SlotType =
	'number' | 'text' | 'bool' | 'player' | 'tag' | 'subject' | 'list' | 'picture';

const ACCEPTS: Record<SlotType, readonly ValueType[]> = {
	number: ['number', 'any'],
	// Anything has a name, so anything can go where text is wanted.
	text: ['text', 'number', 'bool', 'player', 'tag', 'any'],
	bool: ['bool', 'any'],
	player: ['player', 'any'],
	tag: ['tag', 'text', 'any'],
	subject: ['player', 'tag', 'game', 'any'],
	list: ['list', 'player', 'any'],
	picture: ['any'],
};

export function fits(slot: SlotType, type: ValueType): boolean {
	return ACCEPTS[slot].includes(type);
}

/** Free-text fields, by what they hold (the editor suggests values for each). */
export type StringRole =
	| 'key'
	| 'selector'
	| 'pattern'
	| 'scope'
	| 'item'
	| 'rule'
	| 'table'
	| 'widget'
	| 'label'
	| 'text';

export type Field =
	| { name: string; label: string; kind: 'expr'; slot: SlotType }
	| { name: string; label: string; kind: 'exprs'; slot: SlotType; min: number }
	| { name: string; label: string; kind: 'optional-expr'; slot: SlotType }
	| { name: string; label: string; kind: 'string'; role: StringRole }
	| { name: string; label: string; kind: 'number'; min?: number; max?: number }
	| { name: string; label: string; kind: 'bool' }
	| { name: string; label: string; kind: 'enum'; options: readonly (readonly [string, string])[] }
	| { name: string; label: string; kind: 'actions' }
	| { name: string; label: string; kind: 'widget' }
	| { name: string; label: string; kind: 'targets' };

export interface ExprInfo {
	label: string;
	group: string;
	returns: ValueType;
	fields: readonly Field[];
	make: () => Expr;
}

const n = (value: number): Expr => ({ op: 'number', value });
const t = (value: string): Expr => ({ op: 'text', value });
const everyone: Expr = { op: 'players', selector: '' };
const me: Expr = { op: 'event-player' };

/** Where a rule would usually have kept a player's drawing. */
const drawing: Expr = { op: 'get', of: me, key: 'drawing' };

const expr = (name: string, label: string, slot: SlotType): Field => ({
	name,
	label,
	kind: 'expr',
	slot,
});
const str = (name: string, label: string, role: StringRole): Field => ({
	name,
	label,
	kind: 'string',
	role,
});

export const EXPRS: { [Op in Expr['op']]: ExprInfo } = {
	number: {
		label: 'Number',
		group: 'Values',
		returns: 'number',
		fields: [{ name: 'value', label: 'Number', kind: 'number' }],
		make: () => n(0),
	},
	text: {
		label: 'Text',
		group: 'Values',
		returns: 'text',
		fields: [str('value', 'Text', 'text')],
		make: () => t(''),
	},
	bool: {
		label: 'True / false',
		group: 'Values',
		returns: 'bool',
		fields: [{ name: 'value', label: 'Value', kind: 'bool' }],
		make: () => ({ op: 'bool', value: true }),
	},
	nothing: {
		label: 'Nothing',
		group: 'Values',
		returns: 'any',
		fields: [],
		make: () => ({ op: 'nothing' }),
	},
	'event-player': {
		label: 'Event player',
		group: 'Event',
		returns: 'player',
		fields: [],
		make: () => me,
	},
	'event-value': {
		label: 'Event value (the answer)',
		group: 'Event',
		returns: 'any',
		fields: [],
		make: () => ({ op: 'event-value' }),
	},
	item: {
		label: 'Loop item',
		group: 'Event',
		returns: 'any',
		fields: [str('name', 'Item', 'item')],
		make: () => ({ op: 'item', name: 'item' }),
	},
	game: {
		label: 'The game',
		group: 'Game',
		returns: 'game',
		fields: [],
		make: () => ({ op: 'game' }),
	},
	tag: {
		label: 'Tag',
		group: 'Game',
		returns: 'tag',
		fields: [expr('name', 'Name', 'text')],
		make: () => ({ op: 'tag', name: t('team::red') }),
	},
	get: {
		label: 'Data of',
		group: 'Game',
		returns: 'any',
		fields: [expr('of', 'Of', 'subject'), str('key', 'Key', 'key')],
		make: () => ({ op: 'get', of: me, key: 'score' }),
	},
	players: {
		label: 'Players matching',
		group: 'Lists',
		returns: 'list',
		fields: [str('selector', 'Selector (empty: everyone)', 'selector')],
		make: () => everyone,
	},
	tags: {
		label: 'Tags matching',
		group: 'Lists',
		returns: 'list',
		fields: [str('pattern', 'Pattern', 'pattern')],
		make: () => ({ op: 'tags', pattern: 'team::*' }),
	},
	members: {
		label: 'Players with tag',
		group: 'Lists',
		returns: 'list',
		fields: [expr('of', 'Tag', 'tag')],
		make: () => ({ op: 'members', of: { op: 'tag', name: t('team::red') } }),
	},
	'tag-in': {
		label: "Player's tag in scope",
		group: 'Game',
		returns: 'tag',
		fields: [expr('of', 'Player', 'player'), str('scope', 'Scope', 'scope')],
		make: () => ({ op: 'tag-in', of: me, scope: 'team' }),
	},
	count: {
		label: 'Count of',
		group: 'Lists',
		returns: 'number',
		fields: [expr('of', 'List', 'list')],
		make: () => ({ op: 'count', of: everyone }),
	},
	sum: {
		label: 'Total of',
		group: 'Lists',
		returns: 'number',
		fields: [str('key', 'Key', 'key'), expr('of', 'Over', 'list')],
		make: () => ({ op: 'sum', of: everyone, key: 'score' }),
	},
	top: {
		label: 'Top of',
		group: 'Lists',
		returns: 'any',
		fields: [
			expr('of', 'List', 'list'),
			str('key', 'By', 'key'),
			{
				name: 'lowest',
				label: 'Which',
				kind: 'enum',
				options: [
					['false', 'highest'],
					['true', 'lowest'],
				],
			},
		],
		make: () => ({ op: 'top', of: everyone, key: 'score', lowest: false }),
	},
	rows: {
		label: 'Rows of table',
		group: 'Lists',
		returns: 'list',
		fields: [str('table', 'Table', 'table')],
		make: () => ({ op: 'rows', table: 'questions' }),
	},
	filter: {
		label: 'Only those where',
		group: 'Lists',
		returns: 'list',
		fields: [
			expr('of', 'List', 'list'),
			str('as', 'Call each one', 'label'),
			expr('where', 'Where', 'bool'),
		],
		make: () => ({
			op: 'filter',
			of: everyone,
			as: 'it',
			where: {
				op: 'compare',
				fn: '>',
				a: { op: 'get', of: { op: 'item', name: 'it' }, key: 'score' },
				b: n(0),
			},
		}),
	},
	sort: {
		label: 'Sorted by',
		group: 'Lists',
		returns: 'list',
		fields: [
			expr('of', 'List', 'list'),
			str('key', 'By', 'key'),
			{
				name: 'lowest',
				label: 'Order',
				kind: 'enum',
				options: [
					['false', 'highest first'],
					['true', 'lowest first'],
				],
			},
		],
		make: () => ({ op: 'sort', of: everyone, key: 'score', lowest: false }),
	},
	distinct: {
		label: 'Different values of',
		group: 'Lists',
		returns: 'list',
		fields: [str('key', 'Key', 'key'), expr('of', 'Across', 'list')],
		make: () => ({ op: 'distinct', of: { op: 'rows', table: 'questions' }, key: 'category' }),
	},
	'item-at': {
		label: 'Item number',
		group: 'Lists',
		returns: 'any',
		fields: [expr('index', 'Number', 'number'), expr('of', 'Of', 'list')],
		make: () => ({ op: 'item-at', of: everyone, index: n(1) }),
	},
	either: {
		label: 'If … then … else',
		group: 'Logic',
		returns: 'any',
		fields: [
			expr('cond', 'If', 'bool'),
			expr('then', 'Then', 'text'),
			expr('else', 'Else', 'text'),
		],
		make: () => ({
			op: 'either',
			cond: { op: 'bool', value: true },
			then: t('yes'),
			else: t('no'),
		}),
	},
	'is-answer': {
		label: 'Answer matches',
		group: 'Logic',
		returns: 'bool',
		fields: [expr('given', 'Given', 'text'), expr('accepted', 'Accepted (a | b)', 'text')],
		make: () => ({ op: 'is-answer', given: { op: 'event-value' }, accepted: t('Paris') }),
	},
	'random-item': {
		label: 'Random one of',
		group: 'Lists',
		returns: 'any',
		fields: [expr('of', 'List', 'list')],
		make: () => ({ op: 'random-item', of: everyone }),
	},
	'random-number': {
		label: 'Random number',
		group: 'Maths',
		returns: 'number',
		fields: [expr('min', 'From', 'number'), expr('max', 'To', 'number')],
		make: () => ({ op: 'random-number', min: n(1), max: n(6) }),
	},
	math: {
		label: 'Calculate',
		group: 'Maths',
		returns: 'number',
		fields: [
			expr('a', 'A', 'number'),
			{
				name: 'fn',
				label: 'Operation',
				kind: 'enum',
				options: [
					['+', '+'],
					['-', '−'],
					['*', '×'],
					['/', '÷'],
					['%', 'remainder'],
					['min', 'smaller of'],
					['max', 'larger of'],
				],
			},
			expr('b', 'B', 'number'),
		],
		make: () => ({ op: 'math', fn: '+', a: n(0), b: n(1) }),
	},
	compare: {
		label: 'Compare',
		group: 'Logic',
		returns: 'bool',
		fields: [
			expr('a', 'A', 'text'),
			{
				name: 'fn',
				label: 'Comparison',
				kind: 'enum',
				options: [
					['==', 'is'],
					['!=', 'is not'],
					['<', '<'],
					['<=', '≤'],
					['>', '>'],
					['>=', '≥'],
				],
			},
			expr('b', 'B', 'text'),
		],
		make: () => ({ op: 'compare', fn: '>=', a: { op: 'get', of: me, key: 'score' }, b: n(10) }),
	},
	and: {
		label: 'All of',
		group: 'Logic',
		returns: 'bool',
		fields: [{ name: 'of', label: 'Conditions', kind: 'exprs', slot: 'bool', min: 1 }],
		make: () => ({ op: 'and', of: [{ op: 'bool', value: true }] }),
	},
	or: {
		label: 'Any of',
		group: 'Logic',
		returns: 'bool',
		fields: [{ name: 'of', label: 'Conditions', kind: 'exprs', slot: 'bool', min: 1 }],
		make: () => ({ op: 'or', of: [{ op: 'bool', value: true }] }),
	},
	not: {
		label: 'Not',
		group: 'Logic',
		returns: 'bool',
		fields: [expr('of', 'Condition', 'bool')],
		make: () => ({ op: 'not', of: { op: 'bool', value: true } }),
	},
	'has-tag': {
		label: 'Has tag',
		group: 'Logic',
		returns: 'bool',
		fields: [expr('of', 'Who', 'subject'), expr('tag', 'Tag', 'tag')],
		make: () => ({ op: 'has-tag', of: me, tag: { op: 'tag', name: t('team::red') } }),
	},
	matches: {
		label: 'Matches selector',
		group: 'Logic',
		returns: 'bool',
		fields: [expr('of', 'Player', 'player'), str('selector', 'Selector', 'selector')],
		make: () => ({ op: 'matches', of: me, selector: 'team::red' }),
	},
	name: {
		label: 'Name of',
		group: 'Text',
		returns: 'text',
		fields: [expr('of', 'Of', 'text')],
		make: () => ({ op: 'name', of: me }),
	},
	join: {
		label: 'Join text',
		group: 'Text',
		returns: 'text',
		fields: [{ name: 'of', label: 'Parts', kind: 'exprs', slot: 'text', min: 1 }],
		make: () => ({ op: 'join', of: [t('Well done, '), { op: 'name', of: me }] }),
	},
};

export interface ActionInfo {
	label: string;
	group: string;
	fields: readonly Field[];
	make: () => Action;
}

export const ACTIONS: { [Do in Action['do']]: ActionInfo } = {
	set: {
		label: 'Set data',
		group: 'Data and tags',
		fields: [expr('of', 'Of', 'subject'), str('key', 'Key', 'key'), expr('value', 'To', 'text')],
		make: () => ({ do: 'set', of: { op: 'game' }, key: 'round', value: n(1) }),
	},
	add: {
		label: 'Add to',
		group: 'Data and tags',
		fields: [
			expr('of', 'Of', 'subject'),
			str('key', 'Key', 'key'),
			expr('amount', 'Amount', 'number'),
		],
		make: () => ({ do: 'add', of: me, key: 'score', amount: n(1) }),
	},
	'give-tag': {
		label: 'Give tag',
		group: 'Data and tags',
		fields: [expr('to', 'To', 'subject'), expr('tag', 'Tag', 'tag')],
		make: () => ({ do: 'give-tag', to: me, tag: { op: 'tag', name: t('leader') } }),
	},
	'remove-tag': {
		label: 'Remove tag',
		group: 'Data and tags',
		fields: [expr('from', 'From', 'subject'), expr('tag', 'Tag', 'tag')],
		make: () => ({ do: 'remove-tag', from: me, tag: { op: 'tag', name: t('leader') } }),
	},
	'move-to': {
		label: 'Move to',
		group: 'Data and tags',
		fields: [expr('player', 'Player', 'player'), expr('tag', 'Tag', 'tag')],
		make: () => ({ do: 'move-to', player: me, tag: { op: 'tag', name: t('team::red') } }),
	},
	deal: {
		label: 'Deal players into tags',
		group: 'Data and tags',
		fields: [expr('players', 'Players', 'list'), str('into', 'Into tags matching', 'pattern')],
		make: () => ({ do: 'deal', players: everyone, into: 'team::*' }),
	},
	show: {
		label: 'Show',
		group: 'Screens',
		fields: [
			{ name: 'widget', label: 'What', kind: 'widget' },
			{ name: 'to', label: 'To', kind: 'targets' },
			{
				name: 'stage',
				label: 'When',
				kind: 'enum',
				options: [
					['false', 'now'],
					['true', 'in the next scene'],
				],
			},
		],
		make: () => ({
			do: 'show',
			widget: { kind: 'text', title: null, body: t('Hello!') },
			to: { kind: 'everyone' },
			stage: false,
		}),
	},
	publish: {
		label: 'Publish the next scene',
		group: 'Screens',
		fields: [],
		make: () => ({ do: 'publish' }),
	},
	'clear-screens': {
		label: 'Clear screens',
		group: 'Screens',
		fields: [],
		make: () => ({ do: 'clear-screens' }),
	},
	'lock-answers': {
		label: 'Lock answers',
		group: 'Screens',
		fields: [],
		make: () => ({ do: 'lock-answers' }),
	},
	'rearm-buzzers': {
		label: 'Re-open buzzers',
		group: 'Screens',
		fields: [],
		make: () => ({ do: 'rearm-buzzers' }),
	},
	record: {
		label: 'Write in the history',
		group: 'Recap',
		fields: [
			{
				name: 'style',
				label: 'As',
				kind: 'enum',
				options: [
					['note', 'a line'],
					['heading', 'a heading'],
				],
			},
			expr('text', 'Text', 'text'),
			{ name: 'picture', label: 'Drawing', kind: 'optional-expr', slot: 'picture' },
			{
				name: 'secret',
				label: 'Players',
				kind: 'enum',
				options: [
					['false', 'already know this'],
					['true', 'find this out in the recap'],
				],
			},
		],
		make: () => ({
			do: 'record',
			text: { op: 'join', of: [t('Round '), { op: 'get', of: { op: 'game' }, key: 'round' }] },
			picture: null,
			style: 'heading',
			secret: false,
		}),
	},
	recap: {
		label: 'Recap',
		group: 'Recap',
		fields: [
			{
				name: 'show',
				label: 'To everyone',
				kind: 'enum',
				options: [
					['true', 'show it'],
					['false', 'put it away'],
				],
			},
		],
		make: () => ({ do: 'recap', show: true }),
	},
	wait: {
		label: 'Wait',
		group: 'Flow',
		fields: [expr('seconds', 'Seconds', 'number')],
		make: () => ({ do: 'wait', seconds: n(3) }),
	},
	if: {
		label: 'If',
		group: 'Flow',
		fields: [
			expr('cond', 'Condition', 'bool'),
			{ name: 'then', label: 'Then', kind: 'actions' },
			{ name: 'else', label: 'Otherwise', kind: 'actions' },
		],
		make: () => ({ do: 'if', cond: { op: 'bool', value: true }, then: [], else: [] }),
	},
	'for-each': {
		label: 'For each',
		group: 'Flow',
		fields: [
			str('as', 'Item', 'label'),
			expr('in', 'In', 'list'),
			{ name: 'body', label: 'Do', kind: 'actions' },
		],
		make: () => ({ do: 'for-each', in: everyone, as: 'player', body: [] }),
	},
	while: {
		label: 'While',
		group: 'Flow',
		fields: [expr('cond', 'Condition', 'bool'), { name: 'body', label: 'Do', kind: 'actions' }],
		make: () => ({ do: 'while', cond: { op: 'bool', value: false }, body: [] }),
	},
	abort: { label: 'Stop this rule', group: 'Flow', fields: [], make: () => ({ do: 'abort' }) },
	call: {
		label: 'Run rule',
		group: 'Flow',
		fields: [str('rule', 'Rule', 'rule')],
		make: () => ({ do: 'call', rule: '' }),
	},
	log: {
		label: 'Log',
		group: 'Flow',
		fields: [expr('message', 'Message', 'text')],
		make: () => ({ do: 'log', message: t('Got here') }),
	},
};

export const EVENTS: { [On in RuleEvent['on']]: { label: string; make: () => RuleEvent } } = {
	button: { label: 'Host presses a button', make: () => ({ on: 'button', label: 'Go' }) },
	ongoing: { label: 'Ongoing (whenever conditions become true)', make: () => ({ on: 'ongoing' }) },
	'ongoing-each-player': {
		label: 'Ongoing, for each player',
		make: () => ({ on: 'ongoing-each-player' }),
	},
	buzzed: { label: 'A player buzzes in first', make: () => ({ on: 'buzzed' }) },
	answered: { label: 'A player answers', make: () => ({ on: 'answered' }) },
	control: {
		label: 'A custom button or input is used',
		make: () => ({ on: 'control', name: 'go' }),
	},
	joined: { label: 'A player joins', make: () => ({ on: 'joined' }) },
	left: { label: 'A player leaves', make: () => ({ on: 'left' }) },
	subroutine: { label: 'Only when another rule runs it', make: () => ({ on: 'subroutine' }) },
};

export const WIDGETS: { [K in ScriptWidget['kind']]: { label: string; make: () => ScriptWidget } } =
	{
		text: { label: 'Message', make: () => ({ kind: 'text', title: null, body: t('Hello!') }) },
		buzzer: { label: 'Buzzer', make: () => ({ kind: 'buzzer', label: null }) },
		'text-input': {
			label: 'Answer box',
			make: () => ({ kind: 'text-input', prompt: t('Your answer?'), maxLength: 140 }),
		},
		choice: {
			label: 'Choice',
			make: () => ({ kind: 'choice', prompt: t('Pick one'), options: [t('Yes'), t('No')] }),
		},
		flash: { label: 'Colour flash', make: () => ({ kind: 'flash', color: 'green' }) },
		'number-input': {
			label: 'Number box',
			make: () => ({ kind: 'number-input', prompt: t('Your guess?'), unit: null }),
		},
		drawing: {
			label: 'Drawing pad',
			make: () => ({ kind: 'drawing', prompt: t('Draw a cat') }),
		},
		picture: {
			label: 'Someone’s drawing',
			make: () => ({ kind: 'picture', picture: drawing, caption: null }),
		},
		custom: { label: 'Custom widget', make: () => ({ kind: 'custom', widget: 'board' }) },
	};

export const TARGETS: {
	[K in ScriptTargets['kind']]: { label: string; make: () => ScriptTargets };
} = {
	everyone: { label: 'everyone', make: () => ({ kind: 'everyone' }) },
	screens: { label: 'the shared screen', make: () => ({ kind: 'screens' }) },
	players: { label: 'players', make: () => ({ kind: 'players', of: me }) },
	selector: {
		label: 'players matching',
		make: () => ({ kind: 'selector', selector: 'team::red' }),
	},
};

export const COLOR_OPTIONS = COLORS;

/** A fresh expression for a slot: the simplest thing that fits. */
export function defaultFor(slot: SlotType): Expr {
	switch (slot) {
		case 'number':
			return n(0);
		case 'text':
			return t('');
		case 'bool':
			return { op: 'bool', value: true };
		case 'player':
		case 'subject':
			return me;
		case 'tag':
			return { op: 'tag', name: t('team::red') };
		case 'list':
			return everyone;
		case 'picture':
			return drawing;
	}
}
