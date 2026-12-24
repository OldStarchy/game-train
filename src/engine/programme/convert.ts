import { setRules } from '../script/run';
import { initialGameState, type GameData, type GameState } from '../game/state';
import { PROGRAMME_SCHEMA_VERSION, type Programme } from './schema';

const TAG_PREFIX = 'tag:';

/** The parts of a game that a programme describes, as a programme. */
export function programmeFromState(
	state: GameState,
	meta: { name: string; description: string },
): Programme {
	const tagData: Record<string, Record<string, string | number | boolean | null>> = {};
	for (const [subject, entries] of Object.entries(state.data)) {
		if (subject.startsWith(TAG_PREFIX)) tagData[subject.slice(TAG_PREFIX.length)] = { ...entries };
	}
	const onTags = Object.fromEntries(
		Object.entries(state.tags.tags)
			.filter(([, carried]) => carried.length > 0)
			.map(([tag, carried]) => [tag, [...carried]]),
	);
	return {
		schemaVersion: PROGRAMME_SCHEMA_VERSION,
		name: meta.name,
		description: meta.description,
		tags: { names: [...state.tagNames], definitions: { ...state.tagDefs }, onTags },
		data: {
			...(state.data.game && { game: { ...state.data.game } }),
			...(Object.keys(tagData).length > 0 && { tags: tagData }),
		},
		privateKeys: [...state.privateKeys],
		layout: [...state.layout],
		admin: [...state.admin],
		rules: [...state.script.rules],
		tables: [...state.tables],
		widgets: [...state.widgets],
		screen: state.screen,
		settings: [...state.settings],
		guide: state.guide,
		recording: [...state.recording],
	};
}

/**
 * A game set up as a programme describes, keeping whatever is about the
 * players in it now: who's here, their tags and data, what's showing.
 * Loading a programme isn't undoable, so the undo history is cleared.
 */
export function applyProgramme(state: GameState, programme: Programme): GameState {
	const data: Record<string, GameData[string]> = {};
	for (const [subject, entries] of Object.entries(state.data)) {
		if (subject.startsWith('player:')) data[subject] = entries;
	}
	if (programme.data.game) data.game = { ...programme.data.game };
	for (const [tag, entries] of Object.entries(programme.data.tags ?? {})) {
		data[`${TAG_PREFIX}${tag}`] = { ...entries };
	}
	return {
		...state,
		tagNames: [...programme.tags.names],
		tagDefs: { ...programme.tags.definitions },
		tags: { ...state.tags, tags: { ...programme.tags.onTags } },
		data,
		privateKeys: [...programme.privateKeys],
		layout: [...programme.layout],
		admin: [...programme.admin],
		script: setRules(state.script, programme.rules),
		tables: [...programme.tables],
		widgets: [...programme.widgets],
		screen: programme.screen,
		settings: [...programme.settings],
		guide: programme.guide,
		recording: programme.recording,
		undo: [],
	};
}

/** A new game set up from a programme. */
export function stateFromProgramme(programme: Programme): GameState {
	return applyProgramme(initialGameState(), programme);
}

/** A programme for a new, empty game: the defaults a room starts with. */
export function blankProgramme(name: string): Programme {
	return programmeFromState(initialGameState(), { name, description: '' });
}
