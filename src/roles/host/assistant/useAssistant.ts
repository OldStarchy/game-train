import { useEffect, useRef, useState } from 'react';
import {
	AiError,
	DEFAULT_MODEL,
	mergeChanges,
	MODELS,
	ownKeyProvider,
	runTurn,
	type GameFix,
	type Mode,
	type ModelId,
	type Proposal,
} from '../../../assistant';
import type { GameState } from '../../../engine/game';
import type { Programme } from '../../../engine/programme';
import { loadHideSecrets, loadKey, loadModel, storeHideSecrets, storeKey, storeModel } from './key';

export interface AssistantOptions {
	mode: Mode;
	/** The programme (or a live game's setup) as it is now. */
	current: Programme;
	/** The live game, if there is one. */
	game?: GameState;
	/** Make the changes the host accepted: the whole programme with them made, and any fix to the game. */
	onAccept: (next: Programme, fix: GameFix | null) => void;
}

export interface Line {
	from: 'host' | 'claude' | 'app' | 'error';
	text: string;
}

type Messages = Parameters<typeof runTurn>[0]['messages'];

const isModel = (m: string | null): m is ModelId => m !== null && m in MODELS;

/** A conversation with Claude about one programme or game. It lasts as long as the page is open. */
export function useAssistant(options: AssistantOptions) {
	const latest = useRef(options);
	useEffect(() => {
		latest.current = options;
	});

	const [apiKey, setApiKey] = useState(loadKey);
	const [model, setModel] = useState<ModelId>(() => {
		const stored = loadModel();
		return isModel(stored) ? stored : DEFAULT_MODEL;
	});
	const [hideSecrets, setHideSecrets] = useState(loadHideSecrets);
	const [lines, setLines] = useState<Line[]>([]);
	const [writing, setWriting] = useState('');
	const [activity, setActivity] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [proposal, setProposal] = useState<Proposal | null>(null);
	const [spent, setSpent] = useState(0);
	const messages = useRef<Messages>([]);
	/** What became of the last proposal, to mention with the next request. */
	const news = useRef('');
	const abort = useRef<AbortController | null>(null);
	useEffect(
		() => () => {
			abort.current?.abort();
		},
		[],
	);

	const say = (line: Line) => {
		setLines((l) => [...l, line]);
	};

	async function ask(request: string) {
		if (apiKey === null || busy) return;
		const controller = new AbortController();
		abort.current = controller;
		say({ from: 'host', text: request });
		setBusy(true);
		setActivity('Thinking');
		const note = news.current;
		try {
			const { mode, current } = latest.current;
			const result = await runTurn({
				provider: ownKeyProvider(apiKey),
				model,
				mode,
				messages: messages.current,
				request: `${note}${request}`,
				current,
				pending: proposal,
				game: () => {
					const state = latest.current.game;
					return state ? { state, hideSecrets } : null;
				},
				signal: controller.signal,
				onText: setWriting,
				onTextDone: (text) => {
					setWriting('');
					say({ from: 'claude', text });
				},
				onActivity: setActivity,
				onCost: (dollars) => {
					setSpent((s) => s + dollars);
				},
			});
			messages.current = result.messages;
			news.current = '';
			setProposal(result.proposal);
		} catch (e) {
			// The turn never happened, as far as the conversation goes: what was
			// proposed before it still stands.
			if (controller.signal.aborted) say({ from: 'app', text: 'Stopped. Nothing was changed.' });
			else {
				if (e instanceof AiError && e.badKey) {
					setApiKey(null);
					storeKey(null);
				}
				say({
					from: 'error',
					text: e instanceof AiError ? e.message : 'Something went wrong. Nothing was changed.',
				});
			}
		} finally {
			setWriting('');
			setActivity(null);
			setBusy(false);
			abort.current = null;
		}
	}

	return {
		hasKey: apiKey !== null,
		setKey: (key: string | null) => {
			setApiKey(key);
			storeKey(key);
		},
		model,
		setModel: (id: string) => {
			if (!isModel(id)) return;
			setModel(id);
			storeModel(id);
		},
		hideSecrets,
		setHideSecrets: (hide: boolean) => {
			setHideSecrets(hide);
			storeHideSecrets(hide);
			// What was already read can't be unread.
			if (hide) {
				messages.current = [];
				news.current = '';
				setLines([]);
				setProposal(null);
			}
		},
		lines,
		writing,
		activity,
		busy,
		spent,
		ask,
		stop: () => abort.current?.abort(),
		startAgain: () => {
			messages.current = [];
			news.current = '';
			setLines([]);
			setProposal(null);
		},
		proposal,
		accept: () => {
			if (!proposal) return;
			const { current, onAccept } = latest.current;
			onAccept(mergeChanges(proposal.base, proposal.draft, current), proposal.fix);
			news.current = '(The host accepted your changes.) ';
			setProposal(null);
			say({ from: 'app', text: 'Changes made. You can undo them like any other.' });
		},
		discard: () => {
			news.current = '(The host discarded your changes, so the draft is back to how it was.) ';
			setProposal(null);
			say({ from: 'app', text: 'Changes discarded.' });
		},
	};
}
