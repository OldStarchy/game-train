import type { Programme } from '../schema';
import type { Expr } from '../../script/schema';
import type { Element } from '../../widget/schema';
import { builtin } from './base';
import {
	add,
	and,
	box,
	button,
	clear,
	count,
	each,
	either,
	eq,
	everyone,
	forEach,
	g,
	get,
	given,
	gt,
	item,
	join,
	known,
	lock,
	lt,
	me,
	n,
	name,
	ne,
	nothing,
	onControl,
	plus,
	record,
	resetScores,
	rows,
	rule,
	scoreboard,
	set,
	setGame,
	show,
	side,
	t,
	table,
	text,
	where,
} from './build';

/** Everyone draws the same thing, then votes for their favourite. */

const prompts = rows('prompts');
const prompt = g('prompt');
const drawn = where(everyone, 'p', known(get(item('p'), 'drawing')));
const voted = where(everyone, 'p', known(get(item('p'), 'vote')));
const at = (stage: string) => eq(g('stage'), t(stage));
const progress = join(t('Drawing '), g('number'), t(' of '), count(prompts));
const words = get(prompt, 'prompt');
const votes = plus(get(item('p'), 'votes'), n(0));
const votesText = join(votes, either(eq(votes, n(1)), t(' vote'), t(' votes')));
const picture = (of: Expr): Element => ({ el: 'picture', picture: of });

const gallery = (of: Expr, ...under: Element[]): Element => ({
	el: 'grid',
	columns: { op: 'math', fn: 'min', a: count(drawn), b: n(4) },
	children: [each(of, 'p', box(null, picture(get(item('p'), 'drawing')), ...under))],
});
const results = gallery(
	{ op: 'sort', of: drawn, key: 'votes', lowest: false },
	text(name(item('p')), 'normal'),
	text(votesText, 'small', 'muted'),
);
const waitingFor = (done: Expr, word: string): Element[] => [
	text(join(count(done), t(' of '), count(everyone), t(` ${word}`)), 'large', 'muted'),
	{ el: 'bar', value: count(done), max: count(everyone) },
];

export const drawAndVote: Programme = builtin({
	name: 'Draw and vote',
	description: 'Everyone draws the same thing on their phone, then votes for their favourite.',
	guide: {
		host: [
			'Tap "Next drawing". Everyone sees the same prompt and draws it on their phone.',
			'When enough people have sent theirs, tap "Start voting". The drawings go up without names, and everyone picks a favourite that isn\'t their own.',
			'Tap "Show the results" to see who drew what. Every vote is a point.',
			'Write your own prompts under Content. A shared screen makes the gallery much better, but you can play without one.',
		].join('\n\n'),
		players:
			"Draw what the host asks for. The pen draws in front and the brush paints behind, so you can colour in without covering your lines. Remember to send it.\n\nThen vote for the drawing you like best. You can't vote for your own.",
	},
	tables: [
		table(
			'prompts',
			'Prompts',
			[['prompt', 'What to draw']],
			[
				['A cat who has just been fired'],
				['The world’s worst holiday'],
				['A brand new sport'],
				['What the dog is really thinking'],
				['A superhero with a useless power'],
				['Breakfast in the year 3000'],
			],
		),
	],
	// The gallery is written into the history with names once they're known.
	recording: ['scores', 'tags'],
	screen: 'wall',
	layout: [],
	admin: [
		{ kind: 'controls', id: 'controls', widget: 'controls' },
		...builtin({ name: '-', description: '' }).admin,
	],
	widgets: [
		{
			id: 'wall',
			name: 'Gallery (shared screen)',
			children: [
				show(
					known(prompt),
					[
						text(words, 'huge'),
						show(at('drawing'), waitingFor(drawn, 'have sent a drawing')),
						show(at('voting'), [gallery(drawn), ...waitingFor(voted, 'voted')]),
						show(at('results'), [results]),
					],
					[text(t('Draw and vote'), 'huge'), text(t('Warm up your finger'), 'large', 'muted')],
				),
				scoreboard,
			],
		},
		{
			id: 'ballot',
			name: 'Voting (phones)',
			children: [
				show(
					known(get(me, 'vote')),
					[text(t('Voted!'), 'large'), picture(get(get(me, 'vote'), 'drawing'))],
					[
						text(words, 'large'),
						text(t('Which do you like best?'), 'normal', 'muted'),
						{
							el: 'grid',
							columns: n(2),
							children: [
								each(
									where(drawn, 'p', ne(item('p'), me)),
									'p',
									box(
										null,
										picture(get(item('p'), 'drawing')),
										button('vote', t('This one'), { value: item('p'), color: 'blue' }),
									),
								),
							],
						},
					],
				),
			],
		},
		{
			id: 'controls',
			name: 'Host controls',
			children: [
				show(known(prompt), [
					text(progress, 'normal', 'muted'),
					text(words, 'large'),
					show(at('drawing'), [
						...waitingFor(drawn, 'have sent a drawing'),
						button('voting', t('Start voting'), {
							color: 'green',
							disabled: lt(count(drawn), n(2)),
						}),
					]),
					show(at('voting'), [
						...waitingFor(voted, 'voted'),
						button('results', t('Show the results'), { color: 'green' }),
					]),
					show(at('results'), [results]),
				]),
				show(
					lt(plus(g('number'), n(0)), count(prompts)),
					[button('next', t('Next drawing'), { color: 'blue' })],
					[text(t("That's all the prompts."), 'normal', 'muted')],
				),
				show(known(prompt), [button('restart', t('Start again'))]),
			],
		},
	],
	rules: [
		rule('next', 'Next drawing', onControl('next'), [
			setGame('number', plus(g('number'), n(1))),
			setGame('prompt', { op: 'item-at', of: prompts, index: g('number') }),
			setGame('stage', t('drawing')),
			forEach(everyone, 'p', [
				set(item('p'), 'drawing', nothing),
				set(item('p'), 'vote', nothing),
				set(item('p'), 'votes', n(0)),
			]),
			record(words, { heading: true }),
			{
				do: 'show',
				widget: { kind: 'drawing', prompt: words },
				to: { kind: 'everyone' },
				stage: false,
			},
		]),
		rule('drew', 'Keep drawings', { on: 'answered' }, [set(me, 'drawing', given)], [at('drawing')]),
		rule('voting', 'Start voting', onControl('voting'), [
			lock,
			setGame('stage', t('voting')),
			{
				do: 'show',
				widget: { kind: 'custom', widget: 'ballot' },
				to: { kind: 'everyone' },
				stage: false,
			},
		]),
		rule(
			'vote',
			'Vote',
			onControl('vote'),
			[set(me, 'vote', given)],
			[and(at('voting'), eq(get(me, 'vote'), nothing))],
		),
		rule(
			'results',
			'Show the results',
			onControl('results'),
			[
				setGame('stage', t('results')),
				forEach(voted, 'p', [add(get(item('p'), 'vote'), 'votes', n(1))]),
				forEach(where(everyone, 'p', gt(votes, n(0))), 'p', [add(side(item('p')), 'score', votes)]),
				forEach({ op: 'sort', of: drawn, key: 'votes', lowest: false }, 'p', [
					record(join(name(item('p')), t(': '), votesText), {
						picture: get(item('p'), 'drawing'),
					}),
				]),
				clear,
			],
			[at('voting')],
		),
		rule('restart', 'Start again', onControl('restart'), [
			...resetScores,
			setGame('number', n(0)),
			setGame('prompt', nothing),
			setGame('stage', nothing),
			record(t('New game'), { heading: true }),
			clear,
		]),
	],
});
