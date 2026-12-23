import type { Client } from './client';
import type { Json } from './database.types';
import { toBackendError } from './errors';

/**
 * The signed-in host's saved programmes. Bodies come back as plain JSON; the
 * engine's programme schema validates them before anything uses them.
 */

export interface ProgrammeSummary {
	id: string;
	name: string;
	updatedAt: string;
}

export interface SavedProgramme {
	id: string;
	name: string;
	schemaVersion: number;
	body: unknown;
	updatedAt: string;
}

/** A programme to save: its name and version as columns, and the whole programme as the body. */
export interface ProgrammeToSave {
	name: string;
	schemaVersion: number;
	body: Json;
}

export async function listProgrammes(client: Client): Promise<ProgrammeSummary[]> {
	const { data, error } = await client
		.from('programmes')
		.select('id, name, updated_at')
		.order('updated_at', { ascending: false });
	if (error) throw toBackendError(error);
	return data.map((row) => ({ id: row.id, name: row.name, updatedAt: row.updated_at }));
}

export async function getProgramme(client: Client, id: string): Promise<SavedProgramme | null> {
	const { data, error } = await client
		.from('programmes')
		.select('id, name, schema_version, body, updated_at')
		.eq('id', id)
		.maybeSingle();
	if (error) throw toBackendError(error);
	return data
		? {
				id: data.id,
				name: data.name,
				schemaVersion: data.schema_version,
				body: data.body,
				updatedAt: data.updated_at,
			}
		: null;
}

export async function createProgramme(client: Client, programme: ProgrammeToSave): Promise<string> {
	const { data, error } = await client
		.from('programmes')
		.insert({
			name: programme.name,
			schema_version: programme.schemaVersion,
			body: programme.body,
		})
		.select('id')
		.single();
	if (error) throw toBackendError(error);
	return data.id;
}

export async function updateProgramme(
	client: Client,
	id: string,
	programme: ProgrammeToSave,
): Promise<void> {
	const { error } = await client
		.from('programmes')
		.update({
			name: programme.name,
			schema_version: programme.schemaVersion,
			body: programme.body,
		})
		.eq('id', id);
	if (error) throw toBackendError(error);
}

export async function deleteProgramme(client: Client, id: string): Promise<void> {
	const { error } = await client.from('programmes').delete().eq('id', id);
	if (error) throw toBackendError(error);
}
