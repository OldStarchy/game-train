import type { TagPattern } from './tags';

/**
 * Admin widgets: the host's controls, described as data so a programme can
 * define its own (docs/design.md, "Admin widgets"). The host UI renders
 * them; players never see them.
 */

/** One thing shown on a card. */
export type CardField =
	/** A number in game data with −/+ buttons (points, lives). */
	| { kind: 'counter'; key: string; label: string }
	/** Who holds the tag (directly). */
	| { kind: 'members' }
	/** Tags on this tag, as toggles (tags from other scopes only). */
	| { kind: 'tags' };

/** A card for each tag matching a pattern, e.g. one per team. */
export interface CardsWidget {
	kind: 'cards';
	id: string;
	title: string;
	pattern: TagPattern;
	fields: readonly CardField[];
}

/** One of the programme's custom widgets, as controls for the host. */
export interface HostControls {
	kind: 'controls';
	id: string;
	widget: string;
}

export type AdminWidget = CardsWidget | HostControls;

/** Built in: a card per team with its points, members and tags. */
export const TEAM_CARDS: CardsWidget = {
	kind: 'cards',
	id: 'teams',
	title: 'Teams',
	pattern: 'team::*',
	fields: [
		{ kind: 'counter', key: 'score', label: 'Points' },
		{ kind: 'members' },
		{ kind: 'tags' },
	],
};
