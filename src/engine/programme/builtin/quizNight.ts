import type { Programme } from '../schema';
import type { Action } from '../../script/schema';
import { builtin } from './base';
import {
	add,
	and,
	button,
	clear,
	count,
	each,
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
	me,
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

/** Questions one at a time, answered on phones and marked automatically. */

const questions = rows('questions');
const question = g('question');
const option = (i: number) => get(question, `option-${String(i)}`);
const answers = where(everyone, 'p', known(get(item('p'), 'answer')));
const right = where(everyone, 'p', eq(get(item('p'), 'right'), yes));
const asking = eq(g('stage'), t('asking'));
const marked = eq(g('stage'), t('marked'));
const progress = join(t('Question '), g('number'), t(' of '), count(questions));

const ask: Action = when(
	and(known(option(1)), known(option(2))),
	[
		{
			do: 'show',
			widget: {
				kind: 'choice',
				prompt: get(question, 'question'),
				options: [option(1), option(2), option(3), option(4)],
			},
			to: { kind: 'everyone' },
			stage: false,
		},
	],
	[
		{
			do: 'show',
			widget: { kind: 'text-input', prompt: get(question, 'question'), maxLength: 80 },
			to: { kind: 'everyone' },
			stage: false,
		},
	],
);

export const quizNight: Programme = builtin({
	name: 'Quiz night',
	description: 'Ask questions, everyone answers on their phone, and the marking is done for you.',
	guide: {
		host: [
			'Tap "Next question" and read it out. Everyone answers on their phone: you see who has answered as they do.',
			'Tap "Mark" when you\'re ready. Right answers score straight away, and each phone says whether they got it.',
			"If the marking was too strict, tap a player's answer to change it.",
			'Write your own questions under Content. Give a question options to make it multiple choice; leave them empty for typed answers. For a typed answer, separate alternatives with a |, like "UK | United Kingdom".',
			'A shared screen on a TV shows the question, the answer and the scores, but you can play without one.',
		].join('\n\n'),
		players:
			"The host asks a question. Type or tap your answer on your phone; you can change it until the host marks it.\n\nSpelling and capitals don't have to be perfect. Every right answer scores.",
	},
	settings: [
		{
			key: 'points',
			label: 'Points for a right answer',
			hint: '',
			type: { kind: 'number' },
		},
	],
	data: { game: { points: 1 } },
	tables: [
		table(
			'questions',
			'Questions',
			[
				['question', 'Question'],
				['answer', 'Answer'],
				['option-1', 'Option 1'],
				['option-2', 'Option 2'],
				['option-3', 'Option 3'],
				['option-4', 'Option 4'],
			],
			[
				['What is the capital of Japan?', 'Tokyo'],
				['How many sides does a hexagon have?', 'Six | 6'],
				['Which planet is known as the Red Planet?', 'Mars', 'Venus', 'Mars', 'Jupiter', 'Mercury'],
				['What gas do plants take in from the air?', 'Carbon dioxide | CO2'],
				['Which ocean is the largest?', 'Pacific', 'Atlantic', 'Indian', 'Pacific', 'Arctic'],
				['Who painted the Mona Lisa?', 'Leonardo da Vinci | da Vinci | Leonardo'],
				['How many strings does a standard violin have?', '4', '4', '5', '6', '8'],
				['What is the hardest natural substance?', 'Diamond'],
			],
		),
	],
	recording: ['asked', 'answers', 'scores', 'tags'],
	screen: 'quiz-screen',
	admin: [
		{ kind: 'controls', id: 'controls', widget: 'controls' },
		...builtin({ name: '-', description: '' }).admin,
	],
	widgets: [
		{
			id: 'quiz-screen',
			name: 'Shared screen',
			children: [
				show(
					known(question),
					[
						text(progress, 'large', 'muted'),
						text(get(question, 'question'), 'huge'),
						show(asking, [
							text(
								join(count(answers), t(' of '), count(everyone), t(' answered')),
								'large',
								'muted',
							),
							{ el: 'bar', value: count(answers), max: count(everyone) },
						]),
						show(marked, [
							text(join(t('Answer: '), get(question, 'answer')), 'huge', 'green'),
							row(each(right, 'p', text(name(item('p')), 'large', 'green'))),
						]),
					],
					[text(t('Quiz night'), 'huge'), text(t('Get your phones ready'), 'large', 'muted')],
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
					text(join(t('Answer: '), get(question, 'answer')), 'normal', 'green'),
					show(asking, [
						text(join(count(answers), t(' of '), count(everyone), t(' answered'))),
						{ el: 'bar', value: count(answers), max: count(everyone) },
						button('mark', t('Mark'), { color: 'green' }),
					]),
					show(marked, [
						text(t("Tap an answer to change whether it's right."), 'small', 'muted'),
						each(
							answers,
							'p',
							show(
								eq(get(item('p'), 'right'), yes),
								[
									button(
										'flip',
										join(t('✓ '), name(item('p')), t(': '), get(item('p'), 'answer')),
										{
											value: item('p'),
											color: 'green',
										},
									),
								],
								[
									button(
										'flip',
										join(t('✗ '), name(item('p')), t(': '), get(item('p'), 'answer')),
										{
											value: item('p'),
											color: 'red',
										},
									),
								],
							),
						),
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
			forEach(everyone, 'p', [set(item('p'), 'answer', nothing), set(item('p'), 'right', nothing)]),
			ask,
		]),
		rule('answered', 'Remember answers', { on: 'answered' }, [set(me, 'answer', given)], [asking]),
		rule(
			'mark',
			'Mark',
			onControl('mark'),
			[
				lock,
				setGame('stage', t('marked')),
				record(join(t('Answer: '), get(question, 'answer'))),
				forEach(everyone, 'p', [
					when(
						{ op: 'is-answer', given: get(item('p'), 'answer'), accepted: get(question, 'answer') },
						[set(item('p'), 'right', yes), add(side(item('p')), 'score', g('points'))],
						[set(item('p'), 'right', no)],
					),
				]),
				{ do: 'call', rule: 'tell' },
			],
			[asking],
		),
		rule('tell', 'Tell everyone how they did', { on: 'subroutine' }, [
			forEach(everyone, 'p', [
				when(
					eq(get(item('p'), 'right'), yes),
					[
						{
							do: 'show',
							widget: { kind: 'text', title: t('Right!'), body: get(question, 'answer') },
							to: { kind: 'players', of: item('p') },
							stage: false,
						},
					],
					[
						{
							do: 'show',
							widget: {
								kind: 'text',
								title: t('Not this time'),
								body: join(t('The answer is '), get(question, 'answer')),
							},
							to: { kind: 'players', of: item('p') },
							stage: false,
						},
					],
				),
			]),
		]),
		rule(
			'flip',
			'Change the marking',
			onControl('flip'),
			[
				when(
					eq(get(given, 'right'), yes),
					[
						set(given, 'right', no),
						add(side(given), 'score', { op: 'math', fn: '-', a: n(0), b: g('points') }),
					],
					[set(given, 'right', yes), add(side(given), 'score', g('points'))],
				),
				{ do: 'call', rule: 'tell' },
			],
			[marked],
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
