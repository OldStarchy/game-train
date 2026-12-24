import type { Expr } from '../script/schema';
import type { Element } from './schema';

/** What the widget editor offers: each element with its label and a starting point. */
export interface ElementInfo {
	label: string;
	make: () => Element;
}

const t = (value: string): Expr => ({ op: 'text', value });

export const ELEMENTS: { [K in Element['el']]: ElementInfo } = {
	text: {
		label: 'Text',
		make: () => ({ el: 'text', text: t('Hello'), size: 'normal', color: null }),
	},
	button: {
		label: 'Button',
		make: () => ({
			el: 'button',
			name: 'go',
			label: t('Go'),
			value: null,
			disabled: null,
			color: null,
		}),
	},
	field: {
		label: 'Input',
		make: () => ({
			el: 'field',
			name: 'answer',
			label: t('Your answer'),
			type: 'text',
			value: null,
		}),
	},
	bar: {
		label: 'Progress bar',
		make: () => ({
			el: 'bar',
			value: { op: 'get', of: { op: 'event-player' }, key: 'score' },
			max: { op: 'number', value: 10 },
		}),
	},
	picture: {
		label: 'Drawing',
		make: () => ({
			el: 'picture',
			picture: { op: 'get', of: { op: 'event-player' }, key: 'drawing' },
		}),
	},
	stack: {
		label: 'Box',
		make: () => ({ el: 'stack', dir: 'column', color: null, children: [] }),
	},
	grid: {
		label: 'Grid',
		make: () => ({ el: 'grid', columns: { op: 'number', value: 2 }, children: [] }),
	},
	each: {
		label: 'Repeat for each',
		make: () => ({
			el: 'each',
			in: { op: 'players', selector: '' },
			as: 'player',
			children: [
				{
					el: 'text',
					text: { op: 'name', of: { op: 'item', name: 'player' } },
					size: 'normal',
					color: null,
				},
			],
		}),
	},
	when: {
		label: 'Only if',
		make: () => ({ el: 'when', cond: { op: 'bool', value: true }, children: [], otherwise: [] }),
	},
};
