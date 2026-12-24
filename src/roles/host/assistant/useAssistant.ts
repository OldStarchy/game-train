import { useEffect, useRef, useState } from 'react';
import {
	AiError,
	DEFAULT_MODEL,
	mergeChanges,
	MODELS,
	ownKeyProvider,
	runTurn,
	startTurn,
	type GameFix,
	type Mode,
	type ModelId,
	type Proposal,
	type Turn,
} from '../../../assistant';
import { useWakeLock } from '../../../app/hooks/useWakeLock';
import type { GameState } from '../../../engine/game';
import type { Programme } from '../../../engine/programme';
import { loadHideSecrets, loadKey, loadModel, storeHideSecrets, storeKey, storeModel } from './key';
import { untilReconnected } from './untilReconnected';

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

type Messages = Turn['messages'];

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
	/** A request that was stopped or cut off, with what was finished of it. */
	const [unfinished, setUnfinished] = useState<Turn | null>(null);
	const [spent, setSpent] = useState(0);
	const messages = useRef<Messages>([]);
	/** What became of the last proposal, to mention with the next request. */
	const news = useRef('');
	const abort = useRef<AbortController | null>(null);
	// A screen that turns off cuts the connection.
	useWakeLock(busy);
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
		if (busy) return;
		say({ from: 'host', text: request });
		const { mode, current } = latest.current;
		let turn = unfinished;
		if (turn) turn.messages.push({ role: 'user', content: request });
		else
			turn = startTurn({
				mode,
				messages: messages.current,
				request: `${news.current}${request}`,
				current,
				pending: proposal,
				game,
			});
		await work(turn);
	}

	const game = () => {
		const state = latest.current.game;
		return state ? { state, hideSecrets } : null;
	};

	async function work(turn: Turn) {
		if (apiKey === null || busy) return;
		const controller = new AbortController();
		abort.current = controller;
		setUnfinished(null);
		setBusy(true);
		try {
			const result = await runTurn(
				{
					provider: ownKeyProvider(apiKey),
					model,
					mode: latest.current.mode,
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
					untilReconnected: (attempt) => untilReconnected(attempt, controller.signal),
				},
				turn,
			);
			messages.current = result.messages;
			news.current = '';
			setProposal(result.proposal);
		} catch (e) {
			const problem = e instanceof AiError ? e.problem : 'other';
			// What was finished is kept to carry on from. A declined request never
			// happened, as far as the conversation goes.
			if (problem !== 'declined') setUnfinished(turn);
			if (controller.signal.aborted) say({ from: 'app', text: 'Stopped. Nothing was changed.' });
			else {
				if (problem === 'bad-key') {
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

	const forget = () => {
		messages.current = [];
		news.current = '';
		setLines([]);
		setProposal(null);
		setUnfinished(null);
	};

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
			if (hide) forget();
		},
		lines,
		writing,
		activity,
		busy,
		spent,
		ask,
		stop: () => abort.current?.abort(),
		startAgain: forget,
		/** Whether the last request was cut short, and can be carried on with. */
		canCarryOn: unfinished !== null && !busy,
		carryOn: () => {
			if (unfinished) void work(unfinished);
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
