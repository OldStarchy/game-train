import { z } from 'zod';
import { ColorSchema, type Color } from '../../protocol/colors';
import { TEXT_SIZES, type TextSize } from '../../protocol/customWidget';
import { ExprSchema, measure, type Expr } from '../script/schema';

/**
 * Custom widgets (docs/design.md, "Custom widgets"): screens a programme
 * defines as a tree of elements whose text, lists and conditions are the same
 * expressions rules use. "Event player" in them means whoever is looking.
 */

export type Element =
	| { el: 'stack'; dir: 'column' | 'row'; color: Color | null; children: Element[] }
	| { el: 'grid'; columns: Expr; children: Element[] }
	| { el: 'text'; text: Expr; size: TextSize; color: Color | 'muted' | null }
	/** Pressing it fires a "control used" event with `name`; its value is the event value. */
	| {
			el: 'button';
			name: string;
			label: Expr;
			value: Expr | null;
			disabled: Expr | null;
			color: Color | null;
	  }
	/** An input with a send button; what's typed is the event value. */
	| { el: 'field'; name: string; label: Expr; type: 'text' | 'number'; value: Expr | null }
	| { el: 'bar'; value: Expr; max: Expr }
	/** A drawing someone made; nothing if there isn't one. */
	| { el: 'picture'; picture: Expr }
	/** Its children, once per item of a list. */
	| { el: 'each'; in: Expr; as: string; children: Element[] }
	| { el: 'when'; cond: Expr; children: Element[]; otherwise: Element[] };

const MAX_CHILDREN = 50;
const MAX_WIDGET_DEPTH = 24;
const MAX_WIDGET_NODES = 1000;

export const ControlNameSchema = z
	.string()
	.min(1)
	.max(40)
	.regex(/^[a-z0-9][a-z0-9_-]*$/, 'Names are lowercase letters, digits, - and _');
const ItemNameSchema = z.string().min(1).max(40);

export const ElementSchema: z.ZodType<Element> = z.lazy(() => {
	const children = z.array(ElementSchema).max(MAX_CHILDREN);
	return z.discriminatedUnion('el', [
		z.object({
			el: z.literal('stack'),
			dir: z.enum(['column', 'row']),
			color: ColorSchema.nullable(),
			children,
		}),
		z.object({ el: z.literal('grid'), columns: ExprSchema, children }),
		z.object({
			el: z.literal('text'),
			text: ExprSchema,
			size: z.enum(TEXT_SIZES),
			color: z.union([ColorSchema, z.literal('muted')]).nullable(),
		}),
		z.object({
			el: z.literal('button'),
			name: ControlNameSchema,
			label: ExprSchema,
			value: ExprSchema.nullable(),
			disabled: ExprSchema.nullable(),
			color: ColorSchema.nullable(),
		}),
		z.object({
			el: z.literal('field'),
			name: ControlNameSchema,
			label: ExprSchema,
			type: z.enum(['text', 'number']),
			value: ExprSchema.nullable(),
		}),
		z.object({ el: z.literal('picture'), picture: ExprSchema }),
		z.object({ el: z.literal('bar'), value: ExprSchema, max: ExprSchema }),
		z.object({ el: z.literal('each'), in: ExprSchema, as: ItemNameSchema, children }),
		z.object({ el: z.literal('when'), cond: ExprSchema, children, otherwise: children }),
	]);
});

export interface WidgetDef {
	id: string;
	name: string;
	children: Element[];
}

export const WidgetDefSchema: z.ZodType<WidgetDef> = z
	.object({
		id: ControlNameSchema,
		name: z.string().min(1).max(80),
		children: z.array(ElementSchema).max(MAX_CHILDREN),
	})
	.superRefine((widget, ctx) => {
		const { depth, nodes } = measure(widget);
		if (depth > MAX_WIDGET_DEPTH + 1)
			ctx.addIssue({ code: 'custom', message: 'Widget is nested too deeply' });
		if (nodes > MAX_WIDGET_NODES) ctx.addIssue({ code: 'custom', message: 'Widget is too big' });
	});

export const WidgetDefsSchema = z
	.array(WidgetDefSchema)
	.max(50)
	.refine((l) => new Set(l.map((w) => w.id)).size === l.length, 'Two widgets have the same id');
