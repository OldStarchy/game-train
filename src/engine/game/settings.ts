import { z } from 'zod';

/**
 * What a programme lets its host adjust ("points per question"), shown as a
 * plain form. A setting's value is the game's own data under its key, which is
 * where rules and widgets read it.
 */
export type SettingType =
	{ kind: 'number' } | { kind: 'text' } | { kind: 'bool' } | { kind: 'choice'; options: string[] };

export interface Setting {
	key: string;
	label: string;
	hint: string;
	type: SettingType;
}

export const SettingSchema: z.ZodType<Setting> = z.object({
	key: z
		.string()
		.min(1)
		.max(40)
		.regex(/^[a-z0-9][a-z0-9_-]*$/, 'Keys are lowercase letters, digits, - and _'),
	label: z.string().min(1).max(80),
	hint: z.string().max(200),
	type: z.discriminatedUnion('kind', [
		z.object({ kind: z.literal('number') }),
		z.object({ kind: z.literal('text') }),
		z.object({ kind: z.literal('bool') }),
		z.object({
			kind: z.literal('choice'),
			options: z.array(z.string().min(1).max(80)).min(1).max(20),
		}),
	]),
});

export const SettingsSchema = z
	.array(SettingSchema)
	.max(30)
	.refine((l) => new Set(l.map((s) => s.key)).size === l.length, 'Two settings have the same key');

/** How to run and how to play, as plain text. */
export interface Guide {
	host: string;
	players: string;
}

export const MAX_GUIDE = 4000;
export const GuideSchema: z.ZodType<Guide> = z.object({
	host: z.string().max(MAX_GUIDE),
	players: z.string().max(MAX_GUIDE),
});
export const EMPTY_GUIDE: Guide = { host: '', players: '' };
