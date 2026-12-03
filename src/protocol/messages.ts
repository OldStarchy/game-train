import { z } from 'zod';
import { UserIdSchema } from './topics';
import {
	PromptIdSchema,
	WidgetInputSchema,
	WidgetSpecSchema,
	WidgetStateSchema,
} from './widgetSchemas';

/**
 * Messages exchanged over realtime topics. Every inbound message is parsed
 * with these schemas before use; anything that doesn't parse is dropped.
 * Limits on strings and arrays bound the work a malicious peer can cause.
 */

export const PROTOCOL_VERSION = 3;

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

export const DeviceMessageSchema = z.discriminatedUnion('type', [
	HelloSchema,
	PingSchema,
	ByeSchema,
	InputSchema,
	TypingSchema,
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

/** What the device should show. */
export const ViewSchema = z.discriminatedUnion('screen', [
	z.object({ screen: z.literal('lobby'), message: shortText(200).optional() }),
	z.object({
		screen: z.literal('widget'),
		promptId: PromptIdSchema,
		widget: WidgetSpecSchema,
		state: WidgetStateSchema,
	}),
]);
export type View = z.infer<typeof ViewSchema>;

export const ViewMessageSchema = z.object({
	type: z.literal('view'),
	/** Increases with every view sent to this device; stale views are ignored. */
	seq: z.number().int().nonnegative(),
	view: ViewSchema,
});

export const HostDirectMessageSchema = z.discriminatedUnion('type', [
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
