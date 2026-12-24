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
	eq,
	forEach,
	g,
	get,
	given,
	item,
	join,
	known,
	me,
	minus,
	n,
	name,
	no,
	nothing,
	onControl,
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

/**
 * A board of categories and values, played on a shared screen: the host picks
 * clues and judges; phones are only buzzers.
 */

const clues = rows('clues');
const clue = g('clue');
const onScreen = known(clue);

/** The board, a column per category, with `cell` for each clue. */
const board = (cell: Element): Element => ({
	el: 'grid',
	columns: count({ op: 'distinct', of: clues, key: 'category' }),
	children: [
		each(
			{ op: 'distinct', of: clues, key: 'category' },
			'category',
			box(
				null,
				text(item('category')),
				each(where(clues, 'c', eq(get(item('c'), 'category'), item('category'))), 'clue', cell),
			),
		),
	],
});

const asked: Expr = eq(get(item('clue'), 'asked'), yes);
const heading = join(get(clue, 'category'), t(' for '), get(clue, 'value'));

export const categoryBoard: Programme = builtin({
	name: 'Category board',
	description:
		'Pick a category and a value, then first to the buzzer answers. Best with a TV: phones are just buzzers.',
	guide: {
		host: [
			'Open the shared screen on a TV or laptop: it shows the board, the clue and the scores.',
			'Your own controls have the same board. Ask whoever is choosing for a category and value, and tap it.',
			'Read the clue out loud, then tap "Open buzzers". Whoever is first shows up in your controls and on the TV.',
			'You can see the answer; tap Right or Wrong. After a wrong answer everyone else can buzz again. If nobody knows it, tap "Show the answer".',
			'Write your own categories and clues under Content. Make teams if you want people to share a score.',
		].join('\n\n'),
		players:
			'Whoever answered last right picks a category and a value from the board on the screen.\n\nThe host reads the clue. When your buzzer lights up, tap it if you know the answer. The first to buzz answers out loud.\n\nRight answers win the points; wrong ones lose them.',
	},
	settings: [
		{
			key: 'deduct',
			label: 'Wrong answers lose points',
			hint: 'Take the value of the clue away for a wrong answer.',
			type: { kind: 'bool' },
		},
	],
	data: { game: { deduct: true } },
	tables: [
		table(
			'clues',
			'Clues',
			[
				['category', 'Category'],
				['value', 'Value'],
				['clue', 'Clue'],
				['answer', 'Answer'],
			],
			[
				['Space', 100, 'The planet closest to the Sun', 'Mercury'],
				['Space', 200, 'The galaxy we live in', 'The Milky Way'],
				['Space', 300, 'The first person to walk on the Moon', 'Neil Armstrong'],
				['Space', 400, 'The planet with the Great Red Spot', 'Jupiter'],
				['Food', 100, 'The main ingredient of guacamole', 'Avocado'],
				['Food', 200, 'The country gouda cheese comes from', 'The Netherlands'],
				['Food', 300, 'The spice that comes from crocus flowers', 'Saffron'],
				['Food', 400, 'The bean tofu is made from', 'The soybean'],
				['Animals', 100, 'The largest animal ever known to have lived', 'The blue whale'],
				['Animals', 200, 'The number of hearts an octopus has', 'Three'],
				['Animals', 300, 'The only mammals that can truly fly', 'Bats'],
				['Animals', 400, 'A group of crows', 'A murder'],
				['Places', 100, 'The capital of Australia', 'Canberra'],
				['Places', 200, 'The longest river in South America', 'The Amazon'],
				['Places', 300, 'The country with the city of Timbuktu', 'Mali'],
				['Places', 400, 'The smallest country in the world', 'Vatican City'],
			],
		),
	],
	recording: ['scores', 'tags'],
	screen: 'board',
	layout: [],
	admin: [
		{ kind: 'controls', id: 'controls', widget: 'controls' },
		...builtin({ name: '-', description: '' }).admin,
	],
	widgets: [
		{
			id: 'board',
			name: 'Board (shared screen)',
			children: [
				show(
					onScreen,
					[
						text(heading, 'large', 'muted'),
						text(get(clue, 'clue'), 'huge'),
						show(known(g('buzzed')), [box('yellow', text(name(g('buzzed')), 'huge'))]),
						show(eq(g('revealed'), yes), [text(get(clue, 'answer'), 'huge', 'green')]),
					],
					[
						board(
							box(
								'blue',
								show(
									asked,
									[text(t(' '), 'large')],
									[text(join(get(item('clue'), 'value')), 'large')],
								),
							),
						),
					],
				),
				scoreboard,
			],
		},
		{
			id: 'controls',
			name: 'Host controls',
			children: [
				show(
					onScreen,
					[
						text(heading, 'normal', 'muted'),
						text(get(clue, 'clue'), 'large'),
						text(join(t('Answer: '), get(clue, 'answer')), 'normal', 'green'),
						show(
							eq(g('revealed'), yes),
							[button('back', t('Back to the board'), { color: 'blue' })],
							[
								show(
									known(g('buzzed')),
									[
										text(join(name(g('buzzed')), t(' buzzed')), 'large'),
										row(
											button('right', t('Right'), { color: 'green' }),
											button('wrong', t('Wrong'), { color: 'red' }),
										),
									],
									[
										show(
											eq(g('open'), yes),
											[text(t('Buzzers are open…'), 'normal', 'muted')],
											[button('open', t('Open buzzers'), { color: 'blue' })],
										),
									],
								),
								button('reveal', t('Show the answer')),
							],
						),
					],
					[
						text(t('Pick a clue'), 'normal', 'muted'),
						board(
							button('pick', join(get(item('clue'), 'value')), {
								value: item('clue'),
								disabled: asked,
							}),
						),
						button('restart', t('Start again')),
					],
				),
			],
		},
	],
	rules: [
		rule('pick', 'Pick a clue', onControl('pick'), [
			setGame('clue', given),
			record(join(heading, t(': '), get(clue, 'clue')), { heading: true }),
			set(given, 'asked', yes),
			setGame('buzzed', nothing),
			setGame('open', no),
			setGame('revealed', no),
			clear,
		]),
		rule('open', 'Open the buzzers', onControl('open'), [
			setGame('open', yes),
			{
				do: 'show',
				widget: { kind: 'buzzer', label: heading },
				to: { kind: 'everyone' },
				stage: false,
			},
		]),
		rule('buzzed', 'Someone buzzed', { on: 'buzzed' }, [setGame('buzzed', me)], [onScreen]),
		rule(
			'right',
			'Right answer',
			onControl('right'),
			[
				add(side(g('buzzed')), 'score', get(clue, 'value')),
				record(join(name(g('buzzed')), t(' was right: '), get(clue, 'answer'))),
				setGame('revealed', yes),
				setGame('open', no),
				clear,
			],
			[and(onScreen, known(g('buzzed')))],
		),
		rule(
			'wrong',
			'Wrong answer',
			onControl('wrong'),
			[
				record(join(name(g('buzzed')), t(' was wrong'))),
				when(eq(g('deduct'), yes), [
					add(side(g('buzzed')), 'score', minus(n(0), get(clue, 'value'))),
				]),
				setGame('buzzed', nothing),
				{ do: 'rearm-buzzers' },
			],
			[and(onScreen, known(g('buzzed')))],
		),
		rule('reveal', 'Show the answer', onControl('reveal'), [
			record(join(t('Nobody got it: '), get(clue, 'answer'))),
			setGame('revealed', yes),
			setGame('buzzed', nothing),
			setGame('open', no),
			clear,
		]),
		rule('back', 'Back to the board', onControl('back'), [
			setGame('clue', nothing),
			setGame('buzzed', nothing),
			setGame('revealed', no),
			clear,
		]),
		rule('restart', 'Start again', onControl('restart'), [
			...resetScores,
			forEach(clues, 'clue', [set(item('clue'), 'asked', no)]),
			clear,
		]),
	],
});
