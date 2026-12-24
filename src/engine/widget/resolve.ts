import { assertNever } from '../../lib/assertNever';
import { MAX_ELEMENTS, MAX_FIELD_LENGTH, type WidgetNode } from '../../protocol/customWidget';
import type { UserId } from '../../protocol/topics';
import {
	asPicture,
	asSubject,
	EVAL_BUDGET,
	evaluate,
	nameOf,
	toBool,
	toList,
	toNumber,
	type EvalEnv,
	type Value,
	type World,
} from '../script/evaluate';
import { subjectKey } from '../game/state';
import type { Element, WidgetDef } from './schema';

/** A control in a resolved widget, as the host knows it. */
export type Control =
	| { kind: 'button'; name: string; label: string; value: Value; disabled: boolean }
	| { kind: 'field'; name: string; label: string; type: 'text' | 'number' };

export interface ResolvedWidget {
	children: WidgetNode[];
	controls: ReadonlyMap<string, Control>;
}

/** Path segment for a loop item: stable for players, tags and rows as the list around them changes. */
function itemKey(item: Value, index: number): string {
	const subject = asSubject(item);
	return subject === null ? String(index) : subjectKey(subject);
}

/**
 * Evaluate a widget for one viewer (null: the host). Repeatable: the same game
 * gives the same widget, so "random" expressions always give their first value.
 */
export function resolveWidget(def: WidgetDef, viewer: UserId | null, world: World): ResolvedWidget {
	const controls = new Map<string, Control>();
	const budget = { left: EVAL_BUDGET };
	let elements = 0;

	const resolveAll = (list: readonly Element[], path: string, env: EvalEnv): WidgetNode[] =>
		list.flatMap((el, i) => resolve(el, `${path}/${String(i)}`, env));

	function resolve(el: Element, path: string, env: EvalEnv): WidgetNode[] {
		if (++elements > MAX_ELEMENTS) return [];
		const text = (e: Parameters<typeof evaluate>[0], max: number) =>
			nameOf(evaluate(e, env), world).slice(0, max);
		switch (el.el) {
			case 'stack':
				return [
					{
						el: 'stack',
						dir: el.dir,
						...(el.color && { color: el.color }),
						children: resolveAll(el.children, path, env),
					},
				];
			case 'grid':
				return [
					{
						el: 'grid',
						columns: Math.max(1, Math.min(12, Math.round(toNumber(evaluate(el.columns, env))))),
						children: resolveAll(el.children, path, env),
					},
				];
			case 'text':
				return [
					{
						el: 'text',
						text: text(el.text, 1000),
						size: el.size,
						...(el.color && { color: el.color }),
					},
				];
			case 'button': {
				const label = text(el.label, 200);
				const disabled = el.disabled !== null && toBool(evaluate(el.disabled, env));
				controls.set(path, {
					kind: 'button',
					name: el.name,
					label,
					value: el.value === null ? null : evaluate(el.value, env),
					disabled,
				});
				return [{ el: 'button', id: path, label, disabled, ...(el.color && { color: el.color }) }];
			}
			case 'field': {
				const label = text(el.label, 200);
				controls.set(path, { kind: 'field', name: el.name, label, type: el.type });
				return [
					{
						el: 'field',
						id: path,
						label,
						type: el.type,
						value: el.value === null ? '' : text(el.value, MAX_FIELD_LENGTH),
					},
				];
			}
			case 'bar': {
				const max = toNumber(evaluate(el.max, env));
				const value = toNumber(evaluate(el.value, env));
				return [{ el: 'bar', fraction: max > 0 ? Math.max(0, Math.min(1, value / max)) : 0 }];
			}
			case 'picture': {
				const picture = asPicture(evaluate(el.picture, env));
				return picture === null ? [] : [{ el: 'picture', picture }];
			}
			case 'each':
				return toList(evaluate(el.in, env)).flatMap((item, i) =>
					elements > MAX_ELEMENTS
						? []
						: resolveAll(el.children, `${path}:${itemKey(item, i)}`, {
								...env,
								items: { ...env.items, [el.as]: item },
							}),
				);
			case 'when':
				return toBool(evaluate(el.cond, env))
					? resolveAll(el.children, `${path}y`, env)
					: resolveAll(el.otherwise, `${path}n`, env);
			default:
				return assertNever(el);
		}
	}

	const children = resolveAll(def.children, '', {
		world,
		eventPlayer: viewer,
		eventValue: null,
		items: {},
		random: () => 0,
		budget,
	});
	return { children, controls };
}

/** A control a viewer used: its name and the event value, or null if they can't use it now. */
export function controlPressed(
	resolved: ResolvedWidget,
	id: string,
	typed: string | undefined,
): { name: string; label: string; value: Value } | null {
	const control = resolved.controls.get(id);
	if (!control) return null;
	if (control.kind === 'button') {
		return control.disabled
			? null
			: { name: control.name, label: control.label, value: control.value };
	}
	const text = (typed ?? '').trim().slice(0, MAX_FIELD_LENGTH);
	if (control.type === 'text') return { name: control.name, label: control.label, value: text };
	const number = Number(text);
	if (text === '' || !Number.isFinite(number)) return null;
	return { name: control.name, label: control.label, value: number };
}
