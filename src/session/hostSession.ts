import { ConnectionTracker } from '../lib/connectionTracker';
import type { DeviceMessage, RosterEntry, View } from '../protocol/messages';
import type { Drawing } from '../protocol/drawing';
import type { WidgetInput } from '../protocol/widgetSchemas';
import type { UserId } from '../protocol/topics';
import { Listeners } from '../lib/listeners';
import type { HostLink, LinkState, Unsubscribe } from '../transport/types';

export interface Member {
	userId: UserId;
	name: string;
	avatar: string | null;
	/** A shared screen gets views like a player, but isn't one. */
	role: 'player' | 'screen';
}

export interface RoomInfo {
	name: string;
	status: 'lobby' | 'playing' | 'ended';
}

export interface HostSnapshot {
	link: LinkState;
	roster: readonly RosterEntry[];
}

/** A member's response to a widget, as received by the host. */
export interface ReceivedInput {
	from: UserId;
	promptId: number;
	input: WidgetInput;
	/** Host clock when it arrived. */
	receivedAt: number;
}

/** A member's draft status for a text answer. */
export interface ReceivedTyping {
	from: UserId;
	promptId: number;
	active: boolean;
	unsent: boolean;
	receivedAt: number;
}

/** A device asked for a page of an info block (null: back to its preview). */
export interface ReceivedPage {
	from: UserId;
	block: string;
	page: number | null;
}

const NO_PICTURES: ReadonlyMap<string, Drawing> = new Map();

export interface HostSessionOptions {
	/** Monotonic clock in ms. */
	now: () => number;
	/** Silence after which a member counts as disconnected. Default: three heartbeats. */
	connectionTimeoutMs?: number;
	connectionCheckMs?: number;
	/** Shown to members as soon as they're added, until the host sets another view. */
	initialView?: View;
}

/**
 * The host's protocol behaviour on top of a HostLink: answers pings, tracks
 * which members are connected, keeps the roster and each member's current
 * view, and re-sends state to devices when they (re)connect.
 */
export class HostSession {
	private readonly members = new Map<UserId, Member>();
	private readonly views = new Map<
		UserId,
		{ seq: number; view: View; pictures: ReadonlyMap<string, Drawing> }
	>();
	/** Drawings each device has been sent since it last said hello. */
	private readonly sentPictures = new Map<UserId, Set<string>>();
	private readonly tracker: ConnectionTracker<UserId>;
	private readonly changes = new Listeners<[]>();
	private readonly inputs = new Listeners<[ReceivedInput]>();
	private readonly typing = new Listeners<[ReceivedTyping]>();
	private readonly pages = new Listeners<[ReceivedPage]>();
	private scores: { userId: UserId; score: number }[] | undefined;
	private readonly cleanup: Unsubscribe[] = [];
	private check: ReturnType<typeof setInterval> | undefined;
	private lastCheck: number;
	private room: RoomInfo | undefined;
	private snapshot: HostSnapshot;

	constructor(
		private readonly link: HostLink,
		private readonly options: HostSessionOptions,
	) {
		this.tracker = new ConnectionTracker(options.connectionTimeoutMs ?? 15_000);
		this.lastCheck = options.now();
		this.snapshot = { link: link.state, roster: [] };
	}

	start(): void {
		this.cleanup.push(
			this.link.onMessage((from, message) => {
				this.handle(from, message);
			}),
			this.link.onStateChange((state) => {
				this.snapshot = { ...this.snapshot, link: state };
				this.changes.emit();
				if (state === 'connected') this.publishAll();
			}),
		);
		this.check = setInterval(() => {
			this.checkConnections();
		}, this.options.connectionCheckMs ?? 2000);
	}

	getSnapshot = (): HostSnapshot => this.snapshot;

	/** Widget responses from members. */
	onInput(handler: (input: ReceivedInput) => void): Unsubscribe {
		return this.inputs.add(handler);
	}

	/** Draft status of members' text answers. */
	onTyping(handler: (typing: ReceivedTyping) => void): Unsubscribe {
		return this.typing.add(handler);
	}

	/** Members paging through info blocks. */
	onPage(handler: (page: ReceivedPage) => void): Unsubscribe {
		return this.pages.add(handler);
	}

	/** Publish the scoreboard to everyone. Re-sent to devices that reconnect. */
	setScores(scores: { userId: UserId; score: number }[]): void {
		this.scores = scores;
		this.publishScores();
	}

	subscribe = (listener: () => void): Unsubscribe => this.changes.add(listener);

	/** Approved members, from the database. Opens and closes their channels. */
	setMembers(members: Iterable<Member>): void {
		const next = new Map([...members].map((m) => [m.userId, m]));
		for (const id of this.members.keys()) {
			if (!next.has(id)) {
				this.tracker.forget(id);
				this.views.delete(id);
				this.sentPictures.delete(id);
			}
		}
		const added = [...next.keys()].filter((id) => !this.members.has(id));
		this.members.clear();
		for (const [id, member] of next) this.members.set(id, member);
		this.link.setMembers(next.keys());
		const initial = this.options.initialView;
		if (initial) {
			for (const id of added) if (!this.views.has(id)) this.setView(id, initial);
		}
		this.publishRoster();
	}

	setRoom(room: RoomInfo): void {
		this.room = room;
		this.publishRoom();
	}

	/** Show `view` on a member's device, with the drawings it refers to. */
	setView(userId: UserId, view: View, pictures: ReadonlyMap<string, Drawing> = NO_PICTURES): void {
		const seq = (this.views.get(userId)?.seq ?? -1) + 1;
		this.views.set(userId, { seq, view, pictures });
		this.sendPictures(userId, pictures);
		this.send(userId, { type: 'view', seq, view });
	}

	/** Tell a removed member's device to leave. Call before removing them from the members. */
	notifyKicked(userId: UserId, banned: boolean): void {
		this.send(userId, { type: 'kicked', banned });
	}

	async stop(): Promise<void> {
		if (this.check !== undefined) clearInterval(this.check);
		for (const fn of this.cleanup) fn();
		await this.link.close();
	}

	private handle(from: UserId, message: DeviceMessage): void {
		if (!this.members.has(from)) return;
		const now = this.options.now();
		const wasConnected = this.tracker.isConnected(from, now);
		switch (message.type) {
			case 'hello': {
				this.tracker.seen(from, now);
				// The device may have missed anything sent while it was away.
				this.publishRoom();
				this.publishScores();
				const current = this.views.get(from);
				// It may have been reloaded, and lost what it was sent.
				this.sentPictures.delete(from);
				if (current) {
					this.sendPictures(from, current.pictures);
					this.send(from, { type: 'view', seq: current.seq, view: current.view });
				}
				break;
			}
			case 'ping':
				this.tracker.seen(from, now);
				this.send(from, { type: 'pong', id: message.id, hostTime: now });
				break;
			case 'bye':
				this.tracker.forget(from);
				break;
			case 'typing':
				this.tracker.seen(from, now);
				this.typing.emit({
					from,
					promptId: message.promptId,
					active: message.active,
					unsent: message.unsent,
					receivedAt: now,
				});
				break;
			case 'page':
				this.tracker.seen(from, now);
				this.pages.emit({ from, block: message.block, page: message.page });
				break;
			case 'input':
				this.tracker.seen(from, now);
				this.inputs.emit({
					from,
					promptId: message.promptId,
					input: message.input,
					receivedAt: now,
				});
				break;
		}
		if (wasConnected !== this.tracker.isConnected(from, now) || message.type === 'hello') {
			this.publishRoster();
		}
	}

	/** Send the drawings a device doesn't have yet: they never change, so once is enough. */
	private sendPictures(userId: UserId, pictures: ReadonlyMap<string, Drawing>): void {
		const sent = this.sentPictures.get(userId) ?? new Set<string>();
		this.sentPictures.set(userId, sent);
		for (const [id, drawing] of pictures) {
			if (sent.has(id)) continue;
			sent.add(id);
			this.send(userId, { type: 'picture', id, drawing });
		}
	}

	private checkConnections(): void {
		const now = this.options.now();
		const changed = this.tracker.changedBetween(this.members.keys(), this.lastCheck, now);
		this.lastCheck = now;
		if (changed.length > 0) this.publishRoster();
	}

	private publishAll(): void {
		this.publishRoom();
		this.publishRoster();
		this.publishScores();
	}

	private publishScores(): void {
		if (!this.scores) return;
		void this.link.broadcast({ type: 'scores', scores: this.scores }).catch(() => undefined);
	}

	private publishRoom(): void {
		if (!this.room) return;
		void this.link.broadcast({ type: 'room', ...this.room }).catch(() => undefined);
	}

	private publishRoster(): void {
		const now = this.options.now();
		const roster: RosterEntry[] = [...this.members.values()]
			.filter((m) => m.role === 'player')
			.map((m) => ({
				userId: m.userId,
				name: m.name,
				avatar: m.avatar,
				connected: this.tracker.isConnected(m.userId, now),
			}));
		this.snapshot = { ...this.snapshot, roster };
		this.changes.emit();
		void this.link.broadcast({ type: 'roster', players: roster }).catch(() => undefined);
	}

	private send(userId: UserId, message: Parameters<HostLink['sendTo']>[1]): void {
		void this.link.sendTo(userId, message).catch(() => undefined);
	}
}
