import { z } from 'zod';
import { ColorSchema, type Color } from './colors';
import { PictureIdSchema } from './drawing';

/**
 * A custom widget as one device is sent it: the host has already evaluated
 * every expression for this viewer, so it's plain text, boxes and controls.
 * Controls are identified by `id`; what pressing one means stays on the host.
 */

export const TEXT_SIZES = ['small', 'normal', 'large', 'huge'] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

/** Elements in one resolved widget, at most. */
export const MAX_ELEMENTS = 500;
export const MAX_FIELD_LENGTH = 280;

export type WidgetNode =
	| { el: 'stack'; dir: 'column' | 'row'; color?: Color | undefined; children: WidgetNode[] }
	| { el: 'grid'; columns: number; children: WidgetNode[] }
	| { el: 'text'; text: string; size: TextSize; color?: Color | 'muted' | undefined }
	| { el: 'button'; id: string; label: string; disabled: boolean; color?: Color | undefined }
	| { el: 'field'; id: string; label: string; type: 'text' | 'number'; value: string }
	| { el: 'bar'; fraction: number }
	| { el: 'picture'; picture: string };

const ControlIdSchema = z.string().max(400);

export const WidgetNodeSchema: z.ZodType<WidgetNode> = z.lazy(() => {
	const children = z.array(WidgetNodeSchema).max(MAX_ELEMENTS);
	return z.discriminatedUnion('el', [
		z.object({
			el: z.literal('stack'),
			dir: z.enum(['column', 'row']),
			color: ColorSchema.optional(),
			children,
		}),
		z.object({ el: z.literal('grid'), columns: z.number().int().min(1).max(12), children }),
		z.object({
			el: z.literal('text'),
			text: z.string().max(1000),
			size: z.enum(TEXT_SIZES),
			color: z.union([ColorSchema, z.literal('muted')]).optional(),
		}),
		z.object({
			el: z.literal('button'),
			id: ControlIdSchema,
			label: z.string().max(200),
			disabled: z.boolean(),
			color: ColorSchema.optional(),
		}),
		z.object({
			el: z.literal('field'),
			id: ControlIdSchema,
			label: z.string().max(200),
			type: z.enum(['text', 'number']),
			value: z.string().max(MAX_FIELD_LENGTH),
		}),
		z.object({ el: z.literal('picture'), picture: PictureIdSchema }),
		z.object({ el: z.literal('bar'), fraction: z.number().min(0).max(1) }),
	]);
});

/** What a device sends when a control is used. */
export const ControlInputSchema = z.object({
	kind: z.literal('control'),
	id: ControlIdSchema,
	/** The text in a field; absent for buttons. */
	value: z.string().max(MAX_FIELD_LENGTH).optional(),
});
