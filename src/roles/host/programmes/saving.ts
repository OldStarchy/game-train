import type { Client } from '../../../backend/client';
import type { Json } from '../../../backend/database.types';
import { createProgramme, getProgramme, type ProgrammeToSave } from '../../../backend/programmes';
import { createRoom } from '../../../backend/rooms';
import { parseProgramme, stateFromProgramme, type Programme } from '../../../engine/programme';
import { seedRoomGame } from '../useGame';

/** A programme as the database stores it. */
export function toSave(programme: Programme): ProgrammeToSave {
	// A programme is plain data; the round trip makes that visible to the types.
	const body = JSON.parse(JSON.stringify(programme)) as Json;
	return { name: programme.name, schemaVersion: programme.schemaVersion, body };
}

/** Load and check a saved programme. */
export async function loadProgramme(
	client: Client,
	id: string,
): Promise<{ ok: true; programme: Programme; savedAt: string } | { ok: false; error: string }> {
	const saved = await getProgramme(client, id);
	if (!saved) return { ok: false, error: "That programme doesn't exist, or isn't yours." };
	const parsed = parseProgramme(saved.body);
	return parsed.ok ? { ...parsed, savedAt: saved.updatedAt } : parsed;
}

/** Save a new copy of a programme; returns its id. */
export async function saveNewProgramme(client: Client, programme: Programme): Promise<string> {
	return createProgramme(client, toSave(programme));
}

/** Create a room whose game starts set up as the programme describes; returns the room's id. */
export async function startGameFrom(
	client: Client,
	programme: Programme,
	options: { name: string; autoApprove: boolean },
): Promise<string> {
	const room = await createRoom(client, options);
	seedRoomGame(room.id, stateFromProgramme(programme));
	return room.id;
}

/** A link that downloads a programme as a file. */
export function downloadHref(programme: Programme): string {
	return `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(programme, null, 2))}`;
}

export function fileName(programme: Programme): string {
	const slug = programme.name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return `${slug || 'programme'}.json`;
}
