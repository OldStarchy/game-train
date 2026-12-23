import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TestDb, type TestUser } from './db';

let db: TestDb;

beforeAll(async () => {
	db = await TestDb.create();
});

afterAll(async () => {
	await db.close();
});

/** Error message for a statement that is expected to fail. */
async function failure(promise: Promise<unknown>): Promise<string> {
	try {
		await promise;
	} catch (e) {
		return e instanceof Error ? e.message : String(e);
	}
	throw new Error('expected the statement to fail');
}

async function allowHost(user: TestUser) {
	await db.admin('insert into public.allowed_hosts (user_id) values ($1)', [user.id]);
}

async function createRoom(host: TestUser, autoApprove = false) {
	const [room] = await db.as<{ id: string; code: string }>(
		host,
		'insert into public.rooms (name, auto_approve) values ($1, $2) returning id, code',
		['Test night', autoApprove],
	);
	if (!room) throw new Error('room insert returned nothing');
	return room;
}

async function join(user: TestUser, code: string, role = 'player') {
	const [row] = await db.as<{ room_id: string; status: string }>(
		user,
		'select * from public.request_join($1, $2)',
		[code, role],
	);
	if (!row) throw new Error('request_join returned nothing');
	return row;
}

async function setStatus(host: TestUser, roomId: string, user: TestUser, status: string) {
	return db.as(
		host,
		'update public.room_members set status = $3 where room_id = $1 and user_id = $2 returning *',
		[roomId, user.id, status],
	);
}

describe('hosting', () => {
	it('lets allow-listed, non-anonymous users create rooms with a valid code', async () => {
		const host = await db.createUser(false);
		await allowHost(host);
		const room = await createRoom(host);
		expect(room.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/);
		const [canHost] = await db.as<{ can_host: boolean }>(host, 'select public.can_host()');
		expect(canHost?.can_host).toBe(true);
	});

	it('refuses users who are not on the allow-list', async () => {
		const user = await db.createUser(false);
		expect(await failure(createRoom(user))).toMatch(/row-level security/);
	});

	it('refuses anonymous users even if allow-listed', async () => {
		const user = await db.createUser(true);
		await allowHost(user);
		expect(await failure(createRoom(user))).toMatch(/row-level security/);
	});

	it('limits open rooms per host', async () => {
		const host = await db.createUser(false);
		await allowHost(host);
		for (let i = 0; i < 5; i++) await createRoom(host);
		expect(await failure(createRoom(host))).toMatch(/Too many open rooms/);
	});

	it('does not let clients read or write the allow-list', async () => {
		const user = await db.createUser(false);
		expect(await failure(db.as(user, 'select * from public.allowed_hosts'))).toMatch(
			/permission denied/,
		);
		expect(
			await failure(
				db.as(user, 'insert into public.allowed_hosts (user_id) values ($1)', [user.id]),
			),
		).toMatch(/permission denied/);
	});

	it('does not let a client choose the host or code of a room', async () => {
		const host = await db.createUser(false);
		await allowHost(host);
		expect(await failure(db.as(host, `insert into public.rooms (code) values ('AAAAA')`))).toMatch(
			/permission denied/,
		);
	});
});

describe('joining', () => {
	let host: TestUser;
	let room: { id: string; code: string };

	beforeEach(async () => {
		host = await db.createUser(false);
		await allowHost(host);
		room = await createRoom(host);
	});

	it('creates a pending membership, case-insensitively by code', async () => {
		const player = await db.createUser(true);
		const result = await join(player, ` ${room.code.toLowerCase()} `);
		expect(result).toEqual({ room_id: room.id, status: 'pending' });
	});

	it('auto-approves when the room allows it', async () => {
		const autoRoom = await createRoom(host, true);
		const player = await db.createUser(true);
		expect((await join(player, autoRoom.code)).status).toBe('approved');
	});

	it('is idempotent', async () => {
		const player = await db.createUser(true);
		await join(player, room.code);
		await setStatus(host, room.id, player, 'approved');
		expect((await join(player, room.code)).status).toBe('approved');
	});

	it('rejects unknown and ended rooms', async () => {
		const player = await db.createUser(true);
		expect(await failure(join(player, 'ZZZZZ'))).toMatch(/Room not found/);
		await db.as(host, `update public.rooms set status = 'ended' where id = $1`, [room.id]);
		expect(await failure(join(player, room.code))).toMatch(/Room not found/);
	});

	it('does not let players insert memberships directly', async () => {
		const player = await db.createUser(true);
		expect(
			await failure(
				db.as(
					player,
					`insert into public.room_members (room_id, user_id, status) values ($1, $2, 'approved')`,
					[room.id, player.id],
				),
			),
		).toMatch(/permission denied/);
	});

	it('does not accept the moderator role from players', async () => {
		const player = await db.createUser(true);
		expect(await failure(join(player, room.code, 'moderator'))).toMatch(/Invalid role/);
	});

	it('lets kicked players ask again but not banned ones, even after leaving', async () => {
		const kicked = await db.createUser(true);
		await join(kicked, room.code);
		await setStatus(host, room.id, kicked, 'kicked');
		expect((await join(kicked, room.code)).status).toBe('pending');

		const banned = await db.createUser(true);
		await join(banned, room.code);
		await setStatus(host, room.id, banned, 'banned');
		expect(await failure(join(banned, room.code))).toMatch(/Banned/);

		// Leaving must not erase the ban.
		const deleted = await db.as(
			banned,
			'delete from public.room_members where room_id = $1 and user_id = $2 returning *',
			[room.id, banned.id],
		);
		expect(deleted).toHaveLength(0);
		expect(await failure(join(banned, room.code))).toMatch(/Banned/);
	});

	it('caps room size', async () => {
		const bigRoom = await createRoom(host, true);
		for (let i = 0; i < 40; i++) await join(await db.createUser(true), bigRoom.code);
		expect(await failure(join(await db.createUser(true), bigRoom.code))).toMatch(/Room is full/);
	});
});

describe('visibility', () => {
	let host: TestUser;
	let room: { id: string; code: string };
	let alice: TestUser;
	let bob: TestUser;
	let pending: TestUser;
	let outsider: TestUser;

	beforeEach(async () => {
		host = await db.createUser(false);
		await allowHost(host);
		room = await createRoom(host);
		[alice, bob, pending, outsider] = await Promise.all([
			db.createUser(true),
			db.createUser(true),
			db.createUser(true),
			db.createUser(true),
		]);
		for (const [user, name] of [
			[host, 'Host'],
			[alice, 'Alice'],
			[bob, 'Bob'],
			[pending, 'Pending'],
			[outsider, 'Outsider'],
		] as const) {
			await db.as(user, 'insert into public.profiles (user_id, display_name) values ($1, $2)', [
				user.id,
				name,
			]);
		}
		for (const user of [alice, bob, pending]) await join(user, room.code);
		await setStatus(host, room.id, alice, 'approved');
		await setStatus(host, room.id, bob, 'approved');
	});

	const names = async (user: TestUser) =>
		(await db.as<{ display_name: string }>(user, 'select display_name from public.profiles'))
			.map((r) => r.display_name)
			.sort();

	it('host sees every requester, pending included', async () => {
		expect(await names(host)).toEqual(['Alice', 'Bob', 'Host', 'Pending']);
	});

	it('approved members see the host and other approved members', async () => {
		expect(await names(alice)).toEqual(['Alice', 'Bob', 'Host']);
	});

	it('pending members and outsiders see only themselves', async () => {
		expect(await names(pending)).toEqual(['Pending']);
		expect(await names(outsider)).toEqual(['Outsider']);
	});

	it('outsiders cannot see the room; members can', async () => {
		const sql = 'select id from public.rooms where id = $1';
		expect(await db.as(outsider, sql, [room.id])).toHaveLength(0);
		expect(await db.as(pending, sql, [room.id])).toHaveLength(1);
	});

	it('only the host can approve or kick', async () => {
		expect(await setStatus(alice, room.id, pending, 'approved')).toHaveLength(0);
		expect(await setStatus(host, room.id, pending, 'approved')).toHaveLength(1);
	});

	it('users cannot edit other profiles', async () => {
		const updated = await db.as(
			alice,
			`update public.profiles set display_name = 'pwned' where user_id = $1 returning *`,
			[bob.id],
		);
		expect(updated).toHaveLength(0);
	});

	it('rejects oversized or control-character names', async () => {
		const user = await db.createUser(true);
		const insert = (name: string) =>
			db.as(user, 'insert into public.profiles (user_id, display_name) values ($1, $2)', [
				user.id,
				name,
			]);
		expect(await failure(insert('x'.repeat(33)))).toMatch(/display_name_length/);
		expect(await failure(insert('bad\nname'))).toMatch(/display_name_printable/);
	});

	describe('realtime topics', () => {
		const t = (kind: string, uid?: string) =>
			`room:${room.id}:${kind}${uid === undefined ? '' : `:${uid}`}`;

		it('public: host sends, approved members receive', async () => {
			expect(await db.canSend(host, t('public'))).toBe(true);
			expect(await db.canSend(alice, t('public'))).toBe(false);
			expect(await db.canReceive(alice, t('public'))).toBe(true);
			expect(await db.canReceive(pending, t('public'))).toBe(false);
			expect(await db.canReceive(outsider, t('public'))).toBe(false);
		});

		// Realtime requires read permission to join a channel at all, so the
		// sender on each one-way topic must also be able to read it.
		it('to:{uid}: only the host sends; only the host and that member can join', async () => {
			expect(await db.canSend(host, t('to', alice.id))).toBe(true);
			expect(await db.canSend(bob, t('to', alice.id))).toBe(false);
			expect(await db.canSend(alice, t('to', alice.id))).toBe(false);
			expect(await db.canReceive(alice, t('to', alice.id))).toBe(true);
			expect(await db.canReceive(host, t('to', alice.id))).toBe(true);
			expect(await db.canReceive(bob, t('to', alice.id))).toBe(false);
			expect(await db.canReceive(pending, t('to', pending.id))).toBe(false);
		});

		it('from:{uid}: only that member sends; only the host and that member can join', async () => {
			expect(await db.canSend(alice, t('from', alice.id))).toBe(true);
			expect(await db.canSend(bob, t('from', alice.id))).toBe(false);
			expect(await db.canSend(host, t('from', alice.id))).toBe(false);
			expect(await db.canSend(pending, t('from', pending.id))).toBe(false);
			expect(await db.canReceive(host, t('from', alice.id))).toBe(true);
			expect(await db.canReceive(alice, t('from', alice.id))).toBe(true);
			expect(await db.canReceive(bob, t('from', alice.id))).toBe(false);
			expect(await db.canReceive(pending, t('from', pending.id))).toBe(false);
		});

		it('every topic a party needs is joinable by it', async () => {
			// The topics each role's link opens (see src/transport/supabase.ts).
			for (const topic of [t('public'), t('to', alice.id), t('from', alice.id)]) {
				expect(await db.canReceive(host, topic), `host ${topic}`).toBe(true);
				expect(await db.canReceive(alice, topic), `alice ${topic}`).toBe(true);
			}
		});

		it('members: host and anyone with a membership can join; nobody sends', async () => {
			const topic = t('members');
			expect(await db.canReceive(host, topic)).toBe(true);
			expect(await db.canReceive(alice, topic)).toBe(true);
			expect(await db.canReceive(pending, topic)).toBe(true);
			expect(await db.canReceive(outsider, topic)).toBe(false);
			expect(await db.canSend(host, topic)).toBe(false);
			expect(await db.canSend(alice, topic)).toBe(false);
		});

		it('kicked members lose access', async () => {
			await setStatus(host, room.id, alice, 'kicked');
			expect(await db.canReceive(alice, t('public'))).toBe(false);
			expect(await db.canSend(alice, t('from', alice.id))).toBe(false);
		});

		it('rejects malformed and foreign topics', async () => {
			for (const topic of [
				'room',
				`room:${room.id}`,
				`room:${room.id}:public:extra`,
				`room:not-a-uuid:public`,
				`room:${room.id}:to`,
				`room:${room.id}:nope`,
				`other:${room.id}:public`,
			]) {
				expect(await db.canReceive(host, topic), topic).toBe(false);
				expect(await db.canSend(host, topic), topic).toBe(false);
			}
		});

		it('allows only broadcast, not presence', async () => {
			const topic = t('public');
			expect(
				await failure(
					db.as(
						host,
						`insert into realtime.messages (topic, extension) values ($1, 'presence')`,
						[topic],
						topic,
					),
				),
			).toMatch(/row-level security/);
		});
	});
});

describe('profiles', () => {
	const save = (user: TestUser, name: string, avatar: string | null = null) =>
		db.as(user, 'select public.save_profile($1, $2)', [name, avatar]);
	const read = async (user: TestUser) =>
		(
			await db.admin<{ display_name: string; avatar: string | null }>(
				'select display_name, avatar from public.profiles where user_id = $1',
				[user.id],
			)
		)[0];

	it("save_profile creates, then updates, the caller's own profile", async () => {
		const user = await db.createUser(true);
		await save(user, 'First', '🦊');
		expect(await read(user)).toEqual({ display_name: 'First', avatar: '🦊' });
		await save(user, 'Second');
		expect(await read(user)).toEqual({ display_name: 'Second', avatar: null });
	});

	it('save_profile still enforces the column limits', async () => {
		const user = await db.createUser(true);
		expect(await failure(save(user, 'x'.repeat(33)))).toMatch(/display_name_length/);
	});

	// Regression: this is the SQL a PostgREST upsert generates. It must stay
	// refused, since it would let a client rewrite user_id; clients use
	// save_profile instead.
	it('refuses a client upsert that sets user_id', async () => {
		const user = await db.createUser(true);
		const upsert = `insert into public.profiles (user_id, display_name) values ($1, 'x')
			on conflict (user_id) do update set user_id = excluded.user_id, display_name = excluded.display_name`;
		expect(await failure(db.as(user, upsert, [user.id]))).toMatch(/permission denied/);
	});
});

describe('programmes', () => {
	const body = JSON.stringify({ schemaVersion: 1, name: 'Quiz' });

	async function save(user: TestUser, name = 'Quiz', json = body) {
		const [row] = await db.as<{ id: string; owner_id: string }>(
			user,
			'insert into public.programmes (name, schema_version, body) values ($1, 1, $2::jsonb) returning id, owner_id',
			[name, json],
		);
		if (!row) throw new Error('programme insert returned nothing');
		return row;
	}

	it('hosts save programmes as their own', async () => {
		const host = await db.createUser(false);
		await allowHost(host);
		const row = await save(host);
		expect(row.owner_id).toBe(host.id);
	});

	it('are private to their owner', async () => {
		const host = await db.createUser(false);
		await allowHost(host);
		const other = await db.createUser(false);
		await allowHost(other);
		const { id } = await save(host);
		expect(await db.as(other, 'select * from public.programmes where id = $1', [id])).toEqual([]);
		expect(
			await db.as(other, "update public.programmes set name = 'Mine' where id = $1 returning id", [
				id,
			]),
		).toEqual([]);
		expect(
			await db.as(other, 'delete from public.programmes where id = $1 returning id', [id]),
		).toEqual([]);
		expect(await db.as(host, 'select id from public.programmes where id = $1', [id])).toHaveLength(
			1,
		);
	});

	it('refuses players and users who are not allowed to host', async () => {
		expect(await failure(save(await db.createUser(false)))).toMatch(/row-level security/);
		const anon = await db.createUser(true);
		await allowHost(anon);
		expect(await failure(save(anon))).toMatch(/row-level security/);
	});

	it('cannot be given to someone else', async () => {
		const host = await db.createUser(false);
		await allowHost(host);
		const other = await db.createUser(false);
		expect(
			await failure(
				db.as(
					host,
					"insert into public.programmes (owner_id, name, schema_version, body) values ($1, 'x', 1, '{}')",
					[other.id],
				),
			),
		).toMatch(/permission denied/);
		const { id } = await save(host);
		expect(
			await failure(
				db.as(host, 'update public.programmes set owner_id = $2 where id = $1', [id, other.id]),
			),
		).toMatch(/permission denied/);
	});

	it('limits names and body size', async () => {
		const host = await db.createUser(false);
		await allowHost(host);
		expect(await failure(save(host, ''))).toMatch(/programme_name_length/);
		expect(await failure(save(host, 'x'.repeat(81)))).toMatch(/programme_name_length/);
		expect(await failure(save(host, 'Quiz', '[1,2]'))).toMatch(/programme_body_object/);
		const huge = JSON.stringify({ blob: 'x'.repeat(300_000) });
		expect(await failure(save(host, 'Quiz', huge))).toMatch(/programme_body_size/);
	});

	it('limits how many one host keeps', async () => {
		const host = await db.createUser(false);
		await allowHost(host);
		await db.admin(
			"insert into public.programmes (owner_id, name, schema_version, body) select $1, 'p' || n, 1, '{}' from generate_series(1, 100) n",
			[host.id],
		);
		expect(await failure(save(host))).toMatch(/Too many saved programmes/);
	});
});

describe('programme versions', () => {
	interface Version {
		id: string;
		label: string | null;
		n: number;
	}

	async function programme() {
		const host = await db.createUser(false);
		await allowHost(host);
		const [row] = await db.as<{ id: string }>(
			host,
			`insert into public.programmes (name, schema_version, body) values ('Quiz', 1, '{"n":0}') returning id`,
		);
		if (!row) throw new Error('programme insert returned nothing');
		const save = (n: number) =>
			db.as(host, 'update public.programmes set body = $2::jsonb where id = $1', [
				row.id,
				JSON.stringify({ n }),
			]);
		const versions = (user = host) =>
			db.as<Version>(
				user,
				`select id, label, (body ->> 'n')::int as n from public.programme_revisions
				where programme_id = $1 order by created_at desc`,
				[row.id],
			);
		return { host, id: row.id, save, versions };
	}

	it('are recorded with each save that changes something', async () => {
		const { host, id, save, versions } = await programme();
		await save(1);
		await save(1);
		await db.as(host, "update public.programmes set name = 'Renamed' where id = $1", [id]);
		await save(2);
		expect((await versions()).map((v) => v.n)).toEqual([2, 1, 0]);
	});

	it('make way for newer ones, unless named', async () => {
		const { host, save, versions } = await programme();
		const [first] = await versions();
		await db.as(host, "update public.programme_revisions set label = 'Start' where id = $1", [
			first?.id,
		]);
		for (let n = 1; n <= 35; n++) await save(n);
		const kept = await versions();
		expect(kept).toHaveLength(31);
		expect(kept.at(-1)).toMatchObject({ n: 0, label: 'Start' });
		expect(kept.at(-2)?.n).toBe(6);
	});

	it("are private to the programme's owner", async () => {
		const { versions } = await programme();
		const other = await db.createUser(false);
		await allowHost(other);
		const [version] = await versions();
		expect(await versions(other)).toEqual([]);
		expect(
			await db.as(
				other,
				"update public.programme_revisions set label = 'Mine' where id = $1 returning id",
				[version?.id],
			),
		).toEqual([]);
		expect(
			await db.as(other, 'delete from public.programme_revisions where id = $1 returning id', [
				version?.id,
			]),
		).toEqual([]);
		expect(await versions()).toHaveLength(1);
	});

	it("can't be written or rewritten, only named and deleted", async () => {
		const { host, id, versions } = await programme();
		expect(
			await failure(
				db.as(
					host,
					"insert into public.programme_revisions (programme_id, schema_version, body) values ($1, 1, '{}')",
					[id],
				),
			),
		).toMatch(/permission denied/);
		expect(await failure(db.as(host, "update public.programme_revisions set body = '{}'"))).toMatch(
			/permission denied/,
		);
		const [version] = await versions();
		await db.as(host, 'delete from public.programme_revisions where id = $1', [version?.id]);
		expect(await versions()).toEqual([]);
	});

	it('limits how many can be kept by name', async () => {
		const { host, id, save, versions } = await programme();
		await db.admin(
			`insert into public.programme_revisions (programme_id, schema_version, body, label)
			select $1, 1, '{}', 'v' || n from generate_series(1, 20) n`,
			[id],
		);
		await save(1);
		const [latest] = await versions();
		const name = (label: string) =>
			db.as(host, 'update public.programme_revisions set label = $2 where id = $1', [
				latest?.id,
				label,
			]);
		expect(await failure(name('One more'))).toMatch(/Too many save points/);
		// Renaming one that's already named is fine.
		await db.as(host, "update public.programme_revisions set label = 'Better' where label = 'v1'");
	});

	it('go with their programme', async () => {
		const { host, id, save } = await programme();
		await save(1);
		await db.as(host, 'delete from public.programmes where id = $1', [id]);
		expect(
			await db.admin('select id from public.programme_revisions where programme_id = $1', [id]),
		).toEqual([]);
	});
});

describe('retention', () => {
	it('purges idle rooms and stale anonymous users, keeping active ones', async () => {
		const host = await db.createUser(false);
		await allowHost(host);
		const idle = await createRoom(host);
		const active = await createRoom(host);

		const staleIdle = await db.createUser(true);
		const staleActive = await db.createUser(true);
		const fresh = await db.createUser(true);
		await join(staleIdle, idle.code);
		await join(staleActive, active.code);

		await db.admin(
			`update public.rooms set updated_at = now() - interval '25 hours' where id = $1`,
			[idle.id],
		);
		await db.admin(
			`update auth.users set created_at = now() - interval '31 days' where id = any($1)`,
			[[staleIdle.id, staleActive.id]],
		);

		await db.admin('select private.purge_expired()');

		const rooms = await db.admin<{ id: string }>('select id from public.rooms where id = any($1)', [
			[idle.id, active.id],
		]);
		expect(rooms.map((r) => r.id)).toEqual([active.id]);

		const users = await db.admin<{ id: string }>('select id from auth.users where id = any($1)', [
			[staleIdle.id, staleActive.id, fresh.id],
		]);
		expect(users.map((u) => u.id).sort()).toEqual([staleActive.id, fresh.id].sort());
	});

	it('cannot be run by clients', async () => {
		const user = await db.createUser(false);
		expect(await failure(db.as(user, 'select private.purge_expired()'))).toMatch(
			/permission denied/,
		);
	});
});
