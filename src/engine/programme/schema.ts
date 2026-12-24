import { z } from 'zod';
import type { AdminWidget } from '../game/admin';
import type { InfoWidget } from '../game/query';
import { RECORDED, RecordingSchema } from '../game/history';
import { EMPTY_GUIDE, GuideSchema, SettingsSchema } from '../game/settings';
import { DataKeySchema } from '../game/state';
import { TablesSchema } from '../game/tables';
import { TagNameSchema, TagPatternSchema, type TagDefinition } from '../game/tags';
import { RulesSchema } from '../script/schema';
import { WidgetDefsSchema } from '../widget/schema';

/**
 * A programme: a game prepared in advance (docs/design.md, "Programmes").
 * Everything about a game that doesn't depend on who turns up: tags and who
 * can see them, tags on tags (teams' roles), starting data, the players'
 * screen layout, the host's admin widgets and the rules. Programmes are saved
 * and shared, so they're validated here before anything uses them.
 */

export const PROGRAMME_SCHEMA_VERSION = 3;

const MAX_TAGS = 200;

const DataValueSchema = z.union([z.string().max(200), z.number(), z.boolean(), z.null()]);
const EntriesSchema = z
	.record(DataKeySchema, DataValueSchema)
	.refine((r) => Object.keys(r).length <= 100, 'Too many data keys');

const QuerySchema = z.object({
	from: z.enum(['players', 'tags', 'viewer-tags']),
	matching: TagPatternSchema.exactOptional(),
	with: z.string().max(300).exactOptional(),
	select: z.array(z.string().max(40)).min(1).max(8),
	defaults: z.record(z.string().max(40), DataValueSchema).exactOptional(),
	orderBy: z
		.array(z.object({ key: z.string().max(40), dir: z.enum(['asc', 'desc']) }))
		.max(4)
		.exactOptional(),
	limit: z.number().int().positive().max(10_000).exactOptional(),
});

export const InfoWidgetSchema: z.ZodType<InfoWidget> = z.object({
	id: DataKeySchema,
	title: z.string().max(80).exactOptional(),
	template: z.string().max(200).exactOptional(),
	headings: z.array(z.string().max(40)).max(8).exactOptional(),
	preview: z.number().int().min(1).max(50).exactOptional(),
	pageSize: z.number().int().min(1).max(50).exactOptional(),
	query: QuerySchema,
});

const CardsSchema = z.object({
	kind: z.literal('cards'),
	id: DataKeySchema,
	title: z.string().min(1).max(80),
	pattern: TagPatternSchema,
	fields: z
		.array(
			z.discriminatedUnion('kind', [
				z.object({
					kind: z.literal('counter'),
					key: DataKeySchema,
					label: z.string().min(1).max(40),
				}),
				z.object({ kind: z.literal('members') }),
				z.object({ kind: z.literal('tags') }),
			]),
		)
		.max(8),
});

export const AdminWidgetSchema: z.ZodType<AdminWidget> = z.discriminatedUnion('kind', [
	CardsSchema,
	z.object({ kind: z.literal('controls'), id: DataKeySchema, widget: DataKeySchema }),
]);

const TagDefinitionSchema: z.ZodType<TagDefinition> = z.object({
	visibility: z.enum(['everyone', 'holders', 'self', 'host']),
});

/** Data a programme starts a game with: the game's own, and its tags'. Players aren't known yet. */
const StartingDataSchema = z.object({
	game: EntriesSchema.optional(),
	tags: z
		.record(TagNameSchema, EntriesSchema)
		.refine((r) => Object.keys(r).length <= MAX_TAGS, 'Too many tags with data')
		.optional(),
});

export const ProgrammeSchema = z.object({
	schemaVersion: z.literal(PROGRAMME_SCHEMA_VERSION),
	name: z.string().trim().min(1).max(80),
	description: z.string().max(500),
	tags: z.object({
		names: z.array(TagNameSchema).max(MAX_TAGS),
		definitions: z
			.record(TagPatternSchema, TagDefinitionSchema)
			.refine((r) => Object.keys(r).length <= MAX_TAGS, 'Too many tag definitions'),
		/** Tags on tags: `team::red` carries `attacking`. */
		onTags: z
			.record(TagNameSchema, z.array(TagNameSchema).max(50))
			.refine((r) => Object.keys(r).length <= MAX_TAGS, 'Too many tags on tags'),
	}),
	data: StartingDataSchema,
	privateKeys: z.array(DataKeySchema).max(100),
	layout: z.array(InfoWidgetSchema).max(12),
	admin: z.array(AdminWidgetSchema).max(12),
	rules: RulesSchema,
	tables: TablesSchema,
	widgets: WidgetDefsSchema,
	/** The widget shared screens show, by id; null to mirror what everyone is shown. */
	screen: DataKeySchema.nullable(),
	settings: SettingsSchema,
	guide: GuideSchema,
	/** What the engine writes in the history by itself. */
	recording: RecordingSchema,
});

export type Programme = z.infer<typeof ProgrammeSchema>;

/** Bring an older programme up to the current version, one version at a time. */
function migrate(raw: unknown, version: number): unknown {
	let programme = raw as Record<string, unknown>;
	if (version < 2) {
		// v2 added tables, custom widgets, shared screens, settings and guides.
		programme = {
			...programme,
			schemaVersion: 2,
			tables: [],
			widgets: [],
			screen: null,
			settings: [],
			guide: EMPTY_GUIDE,
		};
	}
	if (version < 3) {
		// v3 added what's recorded for the recap.
		programme = { ...programme, schemaVersion: 3, recording: [...RECORDED] };
	}
	return programme;
}

/**
 * Read a programme saved by any version of the app: migrate it to the
 * current schema version, then validate it.
 */
export function parseProgramme(
	raw: unknown,
): { ok: true; programme: Programme } | { ok: false; error: string } {
	const version =
		typeof raw === 'object' && raw !== null && 'schemaVersion' in raw
			? raw.schemaVersion
			: undefined;
	if (typeof version !== 'number') return { ok: false, error: "That isn't a programme." };
	if (version > PROGRAMME_SCHEMA_VERSION) {
		return { ok: false, error: 'That programme was made by a newer version of Game Train.' };
	}
	const parsed = ProgrammeSchema.safeParse(migrate(raw, version));
	if (parsed.success) return { ok: true, programme: parsed.data };
	const issue = parsed.error.issues[0];
	return {
		ok: false,
		error: issue
			? `That programme isn't valid: ${issue.message} (at ${issue.path.join('.') || 'top level'})`
			: "That programme isn't valid.",
	};
}
