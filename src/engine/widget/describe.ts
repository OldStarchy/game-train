import { assertNever } from '../../lib/assertNever';
import { describeExpr, NO_NAMES, type Names } from '../script/describe';
import type { Expr } from '../script/schema';
import type { Element } from './schema';

/** An element as pseudo-code, without the elements inside it. */
export function describeElement(element: Element, names: Names = NO_NAMES): string {
	const say = (e: Expr) => describeExpr(e, names);
	switch (element.el) {
		case 'text':
			return `Text ${say(element.text)}`;
		case 'button':
			return `Button ${say(element.label)}${element.disabled === null ? '' : `, off when ${say(element.disabled)}`}`;
		case 'field':
			return `${element.type === 'number' ? 'Number input' : 'Input'} ${say(element.label)}`;
		case 'bar':
			return `Bar, ${say(element.value)} out of ${say(element.max)}`;
		case 'picture':
			return `Drawing ${say(element.picture)}`;
		case 'stack':
			return element.dir === 'row' ? 'Box, side by side' : 'Box, one above another';
		case 'grid':
			return `Grid, ${say(element.columns)} columns`;
		case 'each':
			return `For each ${element.as} in ${say(element.in)}`;
		case 'when':
			return `If ${say(element.cond)}`;
		default:
			return assertNever(element);
	}
}
