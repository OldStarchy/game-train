import { z } from 'zod';
import type { UserId } from '../../protocol/topics';
import {
	initialManualState,
	type ManualState,
	type Prompt,
	type StagedPrompt,
} from '../segments/manual';
import { initialScriptState, type ScriptState, type Thread } from '../script/state';
import { TEAM_CARDS, type AdminWidget } from './admin';
import type { WidgetDef } from '../widget/schema';
import { EMPTY_HISTORY, RECORDED, type History, type Recorded } from './history';
import type { Pictures } from './pictures';
import type { InfoWidget } from './query';
import { EMPTY_GUIDE, type Guide, type Setting } from './settings';
import type { Table } from './tables';
import { EMPTY_GRAPH, type TagDefinition, type TagGraph, type TagName } from './tags';

/** Game data keys: `score`, `round-points`, `last_winner`. */
export const DataKeySchema = z
	.string()
	.max(40)
	.regex(/^[a-z0-9][a-z0-9_-]*$/, 'Keys are lowercase letters, digits, - and _');

/** A small display value. */
export type DataValue = string | number | boolean | null;

/** Whose data an entry is: a player, a tag, or the game itself. */
export type Subject =
	{ player: UserId } | { tag: TagName } | { row: { table: string; id: string } } | 'game';

export function subjectKey(subject: Subject): string {
	if (subject === 'game') return 'game';
	if ('row' in subject) return `row:${subject.row.table}:${subject.row.id}`;
	return 'player' in subject ? `player:${subject.player}` : `tag:${subject.tag}`;
}

/** Game data (docs/design.md): key–value entries per subject. Scores are `score`. */
export type GameData = Readonly<Record<string, Readonly<Record<string, DataValue>>>>;

/** What one undo step restores. Undo reverts host actions, never players' answers. */
export type UndoEntry = Restore & {
	/** Where the history was, to take back what the action wrote. */
	history?: number;
};

type Restore =
	/**
	 * What's showing and staged. Prompts the action changed are restored as
	 * they were (keeping answers given since); the rest are left as they are.
	 */
	| {
			label: string;
			restore: 'screens';
			prompts: readonly Prompt[];
			touched: readonly number[];
			staged: readonly StagedPrompt[];
	  }
	| { label: string; restore: 'data'; data: GameData; privateKeys: readonly string[] }
	/**
	 * Everything a host-pressed rule could change: tags, data, what's showing
	 * and staged, and running rules.
	 */
	| {
			label: string;
			restore: 'snapshot';
			tags: TagGraph;
			tagNames: readonly TagName[];
			tagDefs: Readonly<Record<string, TagDefinition>>;
			data: GameData;
			privateKeys: readonly string[];
			prompts: readonly Prompt[];
			staged: readonly StagedPrompt[];
			threads: readonly Thread[];
	  }
	| {
			label: string;
			restore: 'tags';
			tags: TagGraph;
			tagNames: readonly TagName[];
			tagDefs: Readonly<Record<string, TagDefinition>>;
	  };

export interface GameState {
	tags: TagGraph;
	/** Tags the host has created, in creation order (for listing, even with no holders). */
	tagNames: readonly TagName[];
	/** Rules per tag or scope pattern (`team::*`). */
	tagDefs: Readonly<Record<string, TagDefinition>>;
	data: GameData;
	/** Data keys only the host may see. */
	privateKeys: readonly string[];
	/** Standing info widgets shown to players: the layout. */
	layout: readonly InfoWidget[];
	/** The host's controls, as data (cards per team, …). */
	admin: readonly AdminWidget[];
	/** The current round type. Only manual mode exists so far. */
	manual: ManualState;
	/** Players in the room, as the engine knows them (for rules and their events). */
	roster: readonly RosterPlayer[];
	/** Content from the programme: question lists and the like. */
	tables: readonly Table[];
	/** The programme's custom widgets. */
	widgets: readonly WidgetDef[];
	/**
	 * The custom widget shared screens show unless told otherwise, by id. Null:
	 * they mirror what everyone is being shown.
	 */
	screen: string | null;
	/** What the programme lets the host adjust; the values are game data. */
	settings: readonly Setting[];
	guide: Guide;
	/** Rules, their running threads and log. */
	script: ScriptState;
	/** Drawings people made, by id. */
	pictures: Pictures;
	nextPicture: number;
	/** What happened, for the recap; and which kinds of thing the engine writes down itself. */
	history: History;
	recording: readonly Recorded[];
	undo: readonly UndoEntry[];
}

export interface RosterPlayer {
	userId: UserId;
	name: string;
}

export const MAX_UNDO = 50;

/** "You're on team red": the viewer's own team, if they can see it. */
export const TEAM_CARD: InfoWidget = {
	id: 'your-team',
	template: "You're on team {value}",
	query: { from: 'viewer-tags', matching: 'team::*', select: ['value'], limit: 1 },
};

/** Any other tags the viewer may know they hold ("You are: traitor"). */
export const TAGS_CARD: InfoWidget = {
	id: 'your-tags',
	title: 'You are',
	query: { from: 'viewer-tags', with: '!team::*', select: ['name'] },
};

/** Team scores, highest first. */
export const TEAM_SCORES_CARD: InfoWidget = {
	id: 'team-scores',
	title: 'Teams',
	headings: ['Team', 'Points'],
	query: {
		from: 'tags',
		matching: 'team::*',
		select: ['value', 'score'],
		defaults: { score: 0 },
		orderBy: [{ key: 'score', dir: 'desc' }],
	},
};

export function initialGameState(): GameState {
	return {
		tags: EMPTY_GRAPH,
		tagNames: [],
		tagDefs: {},
		data: {},
		privateKeys: [],
		layout: [TEAM_CARD, TAGS_CARD, TEAM_SCORES_CARD],
		admin: [TEAM_CARDS],
		roster: [],
		tables: [],
		widgets: [],
		screen: null,
		settings: [],
		guide: EMPTY_GUIDE,
		script: initialScriptState(),
		manual: initialManualState(),
		pictures: {},
		nextPicture: 1,
		history: EMPTY_HISTORY,
		recording: RECORDED,
		undo: [],
	};
}
