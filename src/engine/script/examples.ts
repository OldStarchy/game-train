import type { Action, Expr, Rule } from './schema';

/** Ready-made rules to start from, in the rules editor's "Add an example" menu. */

const t = (value: string): Expr => ({ op: 'text', value });
const n = (value: number): Expr => ({ op: 'number', value });
const me: Expr = { op: 'event-player' };
const everyone: Expr = { op: 'players', selector: '' };
const message = (body: Expr): Action => ({
	do: 'show',
	widget: { kind: 'text', title: null, body },
	to: { kind: 'everyone' },
	stage: false,
});

export interface Example {
	title: string;
	description: string;
	rule: Omit<Rule, 'id'>;
}

export const EXAMPLES: readonly Example[] = [
	{
		title: 'Point for the buzz winner',
		description: 'Whoever wins a buzzer gets a point.',
		rule: {
			name: 'Point for the buzz winner',
			enabled: true,
			event: { on: 'buzzed' },
			conditions: [],
			actions: [{ do: 'add', of: me, key: 'score', amount: n(1) }],
		},
	},
	{
		title: 'Everyone gets a point',
		description: 'A host button that gives every player a point.',
		rule: {
			name: 'Everyone gets a point',
			enabled: true,
			event: { on: 'button', label: 'Everyone +1' },
			conditions: [],
			actions: [
				{
					do: 'for-each',
					in: everyone,
					as: 'player',
					body: [{ do: 'add', of: { op: 'item', name: 'player' }, key: 'score', amount: n(1) }],
				},
			],
		},
	},
	{
		title: 'Right answer scores',
		description:
			'Answers matching the game\'s "answer" data (set it in the inspector) score a point.',
		rule: {
			name: 'Right answer scores',
			enabled: true,
			event: { on: 'answered' },
			conditions: [
				{
					op: 'compare',
					fn: '==',
					a: { op: 'event-value' },
					b: { op: 'get', of: { op: 'game' }, key: 'answer' },
				},
			],
			actions: [{ do: 'add', of: me, key: 'score', amount: n(1) }],
		},
	},
	{
		title: 'Deal into teams',
		description: 'A host button that shares everyone out between the teams at random.',
		rule: {
			name: 'Deal into teams',
			enabled: true,
			event: { on: 'button', label: 'Deal teams' },
			conditions: [],
			actions: [{ do: 'deal', players: everyone, into: 'team::*' }],
		},
	},
	{
		title: 'Countdown to a buzzer',
		description: 'A host button: 3, 2, 1, then a buzzer for everyone.',
		rule: {
			name: 'Countdown to a buzzer',
			enabled: true,
			event: { on: 'button', label: 'Countdown' },
			conditions: [],
			actions: [
				message(t('3')),
				{ do: 'wait', seconds: n(1) },
				message(t('2')),
				{ do: 'wait', seconds: n(1) },
				message(t('1')),
				{ do: 'wait', seconds: n(1) },
				{
					do: 'show',
					widget: { kind: 'buzzer', label: null },
					to: { kind: 'everyone' },
					stage: false,
				},
			],
		},
	},
	{
		title: 'First to 10 wins',
		description: 'When a player reaches 10 points, everyone is told they won.',
		rule: {
			name: 'First to 10 wins',
			enabled: true,
			event: { on: 'ongoing-each-player' },
			conditions: [{ op: 'compare', fn: '>=', a: { op: 'get', of: me, key: 'score' }, b: n(10) }],
			actions: [message({ op: 'join', of: [{ op: 'name', of: me }, t(' wins!')] })],
		},
	},
];
