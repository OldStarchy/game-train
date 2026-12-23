import {
	parseProgramme,
	PROGRAMME_SCHEMA_VERSION,
	type Programme,
} from '../../../engine/programme';

/**
 * Unsaved changes to a programme, kept on this device as they're made: phones
 * close tabs without asking, and a save should be a choice.
 */
export interface Draft {
	/** When the saved version the changes were made to was saved. */
	base: string;
	programme: Programme;
}

const keyFor = (id: string) => `game-train:draft:${id}`;

export function storeDraft(id: string, draft: Draft | null): void {
	try {
		if (draft) localStorage.setItem(keyFor(id), JSON.stringify(draft));
		else localStorage.removeItem(keyFor(id));
	} catch {
		// Storage full or unavailable: the editor still warns before leaving.
	}
}

export function loadDraft(id: string): Draft | null {
	try {
		const raw: unknown = JSON.parse(localStorage.getItem(keyFor(id)) ?? 'null');
		if (typeof raw !== 'object' || raw === null) return null;
		if (!('base' in raw) || typeof raw.base !== 'string' || !('programme' in raw)) return null;
		const { base, programme } = raw;
		// Written by this device and possibly half-built, so it needn't be valid
		// yet; only one from another version of the app has to be migrated.
		if (
			typeof programme === 'object' &&
			programme !== null &&
			'schemaVersion' in programme &&
			programme.schemaVersion === PROGRAMME_SCHEMA_VERSION
		) {
			return { base, programme: programme as Programme };
		}
		const parsed = parseProgramme(programme);
		return parsed.ok ? { base, programme: parsed.programme } : null;
	} catch {
		return null;
	}
}
