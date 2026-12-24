import type { Programme } from '../schema';
import { builtin } from './base';
import {
	add,
	and,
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
	item,
	join,
	known,
	lock,
	lt,
	lte,
	me,
	minus,
	n,
	name,
	no,
	nothing,
	onControl,
	plus,
	record,
	resetScores,
	row,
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
	when,
	where,
	yes,
} from './build';

/** Everyone guesses a number; the closest scores. */

const questions = rows('questions');
const question = g('question');
const unit = get(question, 'unit');
const withUnit = (value: Parameters<typeof join>[0]) => join(value, t(' '), unit);
const guesses = where(everyone, 'p', known(get(item('p'), 'guess')));
const inPlay = where(everyone, 'p', known(get(item('p'), 'distance')));
const asking = eq(g('stage'), t('asking'));
const revealed = eq(g('stage'), t('revealed'));
const progress = join(t('Question '), g('number'), t(' of '), count(questions));
const guess = get(item('p'), 'guess');
const target = get(question, 'answer');

const guessList = row(
	each(
		{ op: 'sort', of: guesses, key: 'guess', lowest: false },
		'p',
		text(
			join(
				either(eq(get(item('p'), 'won'), yes), t('🏆 '), t('')),
				name(item('p')),
				t(': '),
				guess,
			),
			'large',
		),
	),
);

export const closest: Programme = builtin({
	name: 'Closest wins',
	description: 'Everyone guesses a number: a price, a distance, a year. The closest scores.',
	guide: {
		host: [
			'Tap "Next question" and read it out. Everyone puts in a number on their phone.',
			'Tap "Reveal" to show the answer and all the guesses. The closest scores; if it\'s a tie, everyone in it does.',
			'By default, guesses over the answer are out. Turn that off under Settings to make it simply the closest.',
			'Write your own questions under Content.',
		].join('\n\n'),
		players:
			"The host asks a question with a number for an answer. Put in your best guess; you can change it until the host reveals the answer.\n\nThe closest guess scores. Watch out: if the host says so, going over means you're out.",
	},
	settings: [
		{
			key: 'no-over',
			label: 'Going over is out',
			hint: "Guesses above the answer can't win.",
			type: { kind: 'bool' },
		},
		{ key: 'points', label: 'Points for the closest', hint: '', type: { kind: 'number' } },
	],
	data: { game: { 'no-over': true, points: 1 } },
	tables: [
		table(
			'questions',
			'Questions',
			[
				['question', 'Question'],
				['answer', 'Answer'],
				['unit', 'Unit'],
			],
			[
				['How tall is the Eiffel Tower, to its tip?', 330, 'metres'],
				['In what year did the Titanic sink?', 1912, null],
				['How many bones does an adult human have?', 206, 'bones'],
				['How long is a marathon?', 42.195, 'km'],
				['How many keys does a standard piano have?', 88, 'keys'],
				['How many countries are members of the United Nations?', 193, 'countries'],
			],
		),
	],
	recording: ['asked', 'answers', 'scores', 'tags'],
	screen: 'guess-screen',
	admin: [
		{ kind: 'controls', id: 'controls', widget: 'controls' },
		...builtin({ name: '-', description: '' }).admin,
	],
	widgets: [
		{
			id: 'guess-screen',
			name: 'Shared screen',
			children: [
				show(
					known(question),
					[
						text(progress, 'large', 'muted'),
						text(get(question, 'question'), 'huge'),
						show(asking, [
							text(
								join(count(guesses), t(' of '), count(everyone), t(' guessed')),
								'large',
								'muted',
							),
							{ el: 'bar', value: count(guesses), max: count(everyone) },
						]),
						show(revealed, [text(withUnit(target), 'huge', 'green'), guessList]),
					],
					[
						text(t('Closest wins'), 'huge'),
						show(eq(g('no-over'), yes), [text(t("But don't go over"), 'large', 'muted')]),
					],
				),
				scoreboard,
			],
		},
		{
			id: 'controls',
			name: 'Host controls',
			children: [
				show(known(question), [
					text(progress, 'normal', 'muted'),
					text(get(question, 'question'), 'large'),
					text(join(t('Answer: '), withUnit(target)), 'normal', 'green'),
					show(asking, [
						text(join(count(guesses), t(' of '), count(everyone), t(' guessed'))),
						{ el: 'bar', value: count(guesses), max: count(everyone) },
						button('reveal', t('Reveal'), { color: 'green' }),
					]),
					show(revealed, [
						guessList,
						show(eq(count(inPlay), n(0)), [text(t('Nobody wins this one.'), 'normal', 'muted')]),
					]),
				]),
				show(
					lt(plus(g('number'), n(0)), count(questions)),
					[button('next', t('Next question'), { color: 'blue' })],
					[text(t("That's all the questions."), 'normal', 'muted')],
				),
				show(known(question), [button('restart', t('Start again'))]),
			],
		},
	],
	rules: [
		rule('next', 'Next question', onControl('next'), [
			setGame('number', plus(g('number'), n(1))),
			setGame('question', { op: 'item-at', of: questions, index: g('number') }),
			setGame('stage', t('asking')),
			forEach(everyone, 'p', [
				set(item('p'), 'guess', nothing),
				set(item('p'), 'distance', nothing),
				set(item('p'), 'won', no),
			]),
			{
				do: 'show',
				widget: { kind: 'number-input', prompt: get(question, 'question'), unit },
				to: { kind: 'everyone' },
				stage: false,
			},
		]),
		rule('guessed', 'Remember guesses', { on: 'answered' }, [set(me, 'guess', given)], [asking]),
		rule(
			'reveal',
			'Reveal and score',
			onControl('reveal'),
			[
				lock,
				setGame('stage', t('revealed')),
				record(join(t('Answer: '), withUnit(target))),
				forEach(guesses, 'p', [
					when(
						lte(guess, target),
						[set(item('p'), 'distance', minus(target, guess))],
						[when(eq(g('no-over'), yes), [], [set(item('p'), 'distance', minus(guess, target))])],
					),
				]),
				setGame('best', get({ op: 'top', of: inPlay, key: 'distance', lowest: true }, 'distance')),
				forEach(inPlay, 'p', [
					when(eq(get(item('p'), 'distance'), g('best')), [
						set(item('p'), 'won', yes),
						add(side(item('p')), 'score', g('points')),
					]),
				]),
				forEach(everyone, 'p', [
					{
						do: 'show',
						widget: {
							kind: 'text',
							title: either(
								eq(get(item('p'), 'won'), yes),
								t('Closest!'),
								either(
									and(known(guess), eq(get(item('p'), 'distance'), nothing)),
									t('Over!'),
									t('Not this time'),
								),
							),
							body: join(t('The answer is '), withUnit(target)),
						},
						to: { kind: 'players', of: item('p') },
						stage: false,
					},
				]),
			],
			[asking],
		),
		rule('restart', 'Start again', onControl('restart'), [
			...resetScores,
			setGame('number', n(0)),
			setGame('question', nothing),
			setGame('stage', nothing),
			clear,
		]),
	],
});
