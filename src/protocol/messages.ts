import { z } from 'zod';
import { DrawingSchema, PictureIdSchema } from './drawing';
import { UserIdSchema } from './topics';
import {
	PromptIdSchema,
	WidgetInputSchema,
	WidgetContentSchema,
	WidgetStateSchema,
} from './widgetSchemas';

/**
 * Messages exchanged over realtime topics. Every inbound message is parsed
 * with these schemas before use; anything that doesn't parse is dropped.
 * Limits on strings and arrays bound the work a malicious peer can cause.
 */

export const PROTOCOL_VERSION = 7;

const timestamp = z.number().nonnegative();
const shortText = (max: number) => z.string().max(max);

// ---------------------------------------------------------------------------
// Device → host (room:{id}:from:{uid})
// ---------------------------------------------------------------------------

/** Sent whenever a device (re)connects; the host replies with current state. */
export const HelloSchema = z.object({
	type: z.literal('hello'),
	protocol: z.number().int(),
});

/** Clock calibration and heartbeat. `sentAt` is the device's monotonic clock. */
export const PingSchema = z.object({
	type: z.literal('ping'),
	id: z.number().int().nonnegative(),
	sentAt: timestamp,
});

/** The device is leaving deliberately (tab closed, left the room). */
export const ByeSchema = z.object({ type: z.literal('bye') });

/** A response to the widget the device is showing. */
export const InputSchema = z.object({
	type: z.literal('input'),
	promptId: PromptIdSchema,
	input: WidgetInputSchema,
});

/**
 * Draft status for a text answer, so the host can see who's still writing.
 * Sent when it changes, and repeated while typing. Never carries the text.
 */
export const TypingSchema = z.object({
	type: z.literal('typing'),
	promptId: PromptIdSchema,
	/** A key was pressed in the last few seconds. */
	active: z.boolean(),
	/** There's text in the box that hasn't been sent (or differs from what was sent). */
	unsent: z.boolean(),
});

/**
 * Which page of an info block the device wants to see: a page number to
 * expand it, or null for its collapsed preview.
 */
export const PageSchema = z.object({
	type: z.literal('page'),
	block: shortText(40),
	page: z.number().int().nonnegative().max(1_000_000).nullable(),
});

export const DeviceMessageSchema = z.discriminatedUnion('type', [
	HelloSchema,
	PingSchema,
	ByeSchema,
	InputSchema,
	TypingSchema,
	PageSchema,
]);
export type DeviceMessage = z.infer<typeof DeviceMessageSchema>;

// ---------------------------------------------------------------------------
// Host → one device (room:{id}:to:{uid})
// ---------------------------------------------------------------------------

export const PongSchema = z.object({
	type: z.literal('pong'),
	id: z.number().int().nonnegative(),
	/** Host's monotonic clock when the ping was handled. */
	hostTime: timestamp,
});

export const KickedSchema = z.object({
	type: z.literal('kicked'),
	banned: z.boolean(),
});

/** A widget the device is being asked to respond to (or just shown). */
export const PromptBlockSchema = z.object({
	kind: z.literal('prompt'),
	promptId: PromptIdSchema,
	widget: WidgetContentSchema,
	state: WidgetStateSchema,
});
export type PromptBlock = z.infer<typeof PromptBlockSchema>;

/** A display-only value in an info widget's result. */
export const CellSchema = z.union([shortText(200), z.number(), z.boolean(), z.null()]);

/** Rows of an info block sent at once: a preview or one page. */
export const MAX_BLOCK_ROWS = 50;

const RowSchema = z.array(CellSchema).max(8);

/**
 * An info widget's result for this device: its query already evaluated on
 * the host, as this viewer. With a template, the first row fills `{column}`
 * placeholders; otherwise the rows are shown as a list or table.
 *
 * Only a window of the result is sent: the preview (collapsed) or one page
 * (expanded). `offset` is the index of the first row sent and `total` the
 * number of rows in the whole result.
 */
export const InfoBlockSchema = z.object({
	kind: z.literal('info'),
	id: shortText(40),
	title: shortText(80).optional(),
	template: shortText(200).optional(),
	columns: z.array(shortText(40)).max(8),
	/** Column headings to show, when they differ from the column keys. */
	headings: z.array(shortText(40)).max(8).optional(),
	rows: z.array(RowSchema).max(MAX_BLOCK_ROWS),
	offset: z.number().int().nonnegative(),
	total: z.number().int().nonnegative(),
	/** Set when showing pages of this size rather than the preview. */
	pageSize: z.number().int().positive().max(MAX_BLOCK_ROWS).optional(),
	/** The rows are in a meaningful order, so their positions are worth showing. */
	ranked: z.boolean().optional(),
	/** With `ranked`: each row's rank (rows that tie share one), aligned with `rows`. */
	ranks: z.array(z.number().int().positive()).max(MAX_BLOCK_ROWS).optional(),
	/** The viewer's own row (their player, or their team), wherever it falls. */
	own: z
		.object({
			index: z.number().int().nonnegative(),
			rank: z.number().int().positive().optional(),
			cells: RowSchema,
		})
		.optional(),
});
export type InfoBlock = z.infer<typeof InfoBlockSchema>;

/** How to play, from the programme. */
export const GuideBlockSchema = z.object({ kind: z.literal('guide'), text: shortText(4000) });

/** One line of the recap. `secret`: players weren't all told at the time. */
export const RecapEntrySchema = z.object({
	id: z.number().int().positive(),
	kind: z.enum(['heading', 'note', 'asked', 'answer', 'told', 'buzz', 'score', 'tag']),
	text: shortText(600),
	secret: z.boolean(),
	picture: PictureIdSchema.optional(),
});
export type RecapEntry = z.infer<typeof RecapEntrySchema>;

/** A page of what happened in the game, once the host shows it. */
export const RecapSchema = z.object({
	entries: z.array(RecapEntrySchema).max(20),
	page: z.number().int().nonnegative(),
	pages: z.number().int().positive(),
});
export type Recap = z.infer<typeof RecapSchema>;

export const RecapBlockSchema = RecapSchema.extend({ kind: z.literal('recap') });

export const BlockSchema = z.discriminatedUnion('kind', [
	PromptBlockSchema,
	InfoBlockSchema,
	GuideBlockSchema,
	RecapBlockSchema,
]);
export type Block = z.infer<typeof BlockSchema>;

/**
 * What the device should show. `layout` is the game's view: standing info
 * widgets (which rarely change) and, when the device is being asked
 * something, the current prompt.
 */
export const ViewSchema = z.discriminatedUnion('screen', [
	z.object({ screen: z.literal('lobby'), message: shortText(200).optional() }),
	/** A shared screen: what the room is looking at, and the standing info. */
	z.object({
		screen: z.literal('shared'),
		content: WidgetContentSchema.nullable(),
		/** Who won the buzzer being shown. */
		buzzed: shortText(40).nullable(),
		info: z.array(InfoBlockSchema).max(12),
		recap: RecapSchema.nullable(),
	}),
	z.object({ screen: z.literal('layout'), blocks: z.array(BlockSchema).max(14) }),
]);
export type View = z.infer<typeof ViewSchema>;

export const ViewMessageSchema = z.object({
	type: z.literal('view'),
	/** Increases with every view sent to this device; stale views are ignored. */
	seq: z.number().int().nonnegative(),
	view: ViewSchema,
});

/** A drawing a view refers to by id. Sent to a device once, before the view. */
export const PictureMessageSchema = z.object({
	type: z.literal('picture'),
	id: PictureIdSchema,
	drawing: DrawingSchema,
});

export const HostDirectMessageSchema = z.discriminatedUnion('type', [
	PictureMessageSchema,
	PongSchema,
	KickedSchema,
	ViewMessageSchema,
]);
export type HostDirectMessage = z.infer<typeof HostDirectMessageSchema>;

// ---------------------------------------------------------------------------
// Host → everyone (room:{id}:public)
// ---------------------------------------------------------------------------

export const RosterEntrySchema = z.object({
	userId: UserIdSchema,
	name: shortText(32),
	avatar: shortText(16).nullable(),
	connected: z.boolean(),
});
export type RosterEntry = z.infer<typeof RosterEntrySchema>;

export const RosterSchema = z.object({
	type: z.literal('roster'),
	players: z.array(RosterEntrySchema).max(40),
});

export const RoomStateSchema = z.object({
	type: z.literal('room'),
	name: shortText(60),
	status: z.enum(['lobby', 'playing', 'ended']),
});

export const ScoresSchema = z.object({
	type: z.literal('scores'),
	scores: z.array(z.object({ userId: UserIdSchema, score: z.number().int() })).max(40),
});

export const HostBroadcastMessageSchema = z.discriminatedUnion('type', [
	RosterSchema,
	RoomStateSchema,
	ScoresSchema,
]);
export type HostBroadcastMessage = z.infer<typeof HostBroadcastMessageSchema>;

/** Anything a device can receive, from either of its host topics. */
export type HostMessage = HostDirectMessage | HostBroadcastMessage;
