import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { reduceSetup, type GameAction } from '../../../engine/game';
import {
	edit,
	programmeFromState,
	redo,
	startEditing,
	stateFromProgramme,
	undo,
	type Editing,
	type Programme,
} from '../../../engine/programme';
import { monotonicNow } from '../../../lib/clock';
import { loadDraft, storeDraft } from './draft';

const STORE_AFTER_MS = 400;

/** What was found on opening: nothing, changes picked up again, or changes to an older version. */
export type Recovered = 'none' | 'restored' | Programme;

/**
 * A programme open for editing: panels see it as a game that's been set up,
 * and every action they dispatch is an undoable edit. Unsaved changes are
 * kept on this device.
 */
export function useProgrammeEditor(id: string, loaded: Programme, savedAt: string) {
	const [saved, setSaved] = useState({ programme: loaded, at: savedAt });
	const [draft] = useState(() => loadDraft(id));
	const current = draft?.base === savedAt;
	const [editing, setEditing] = useState<Editing>(() => {
		const start = startEditing(loaded);
		return draft && current ? edit(start, draft.programme, 0, 'unsaved changes') : start;
	});
	const [recovered, setRecovered] = useState<Recovered>(() =>
		!draft ? 'none' : current ? 'restored' : draft.programme,
	);

	const { present } = editing;
	const state = useMemo(() => stateFromProgramme(present), [present]);
	const dirty = useMemo(
		() => JSON.stringify(present) !== JSON.stringify(saved.programme),
		[present, saved.programme],
	);

	const dispatch = useCallback((action: GameAction) => {
		const now = monotonicNow();
		setEditing((e) => {
			const next = reduceSetup(stateFromProgramme(e.present), action, { now });
			return edit(e, programmeFromState(next, e.present), now);
		});
	}, []);
	const change = useCallback((patch: Partial<Programme>, label?: string) => {
		const now = monotonicNow();
		setEditing((e) => edit(e, { ...e.present, ...patch }, now, label));
	}, []);

	// Keep unsaved changes, soon after they're made and at once if the page is
	// hidden (it may never be shown again).
	const pending = useRef<(() => void) | null>(null);
	useEffect(() => {
		// Changes that weren't picked up stay stored until they're dealt with.
		if (typeof recovered === 'object' && !dirty) return;
		const store = () => {
			pending.current = null;
			storeDraft(id, dirty ? { base: saved.at, programme: present } : null);
		};
		pending.current = store;
		const timer = setTimeout(store, STORE_AFTER_MS);
		return () => {
			clearTimeout(timer);
		};
	}, [id, dirty, present, saved.at, recovered]);
	useEffect(() => {
		const flush = () => {
			if (document.visibilityState === 'hidden') pending.current?.();
		};
		document.addEventListener('visibilitychange', flush);
		return () => {
			document.removeEventListener('visibilitychange', flush);
			pending.current?.();
		};
	}, []);

	return {
		programme: present,
		state,
		dispatch,
		change,
		dirty,
		undoLabel: editing.past.at(-1)?.label ?? null,
		redoLabel: editing.future.at(-1)?.label ?? null,
		undo: useCallback(() => {
			setEditing(undo);
		}, []),
		redo: useCallback(() => {
			setEditing(redo);
		}, []),
		/** `programme` is now what's stored, as of `at`. */
		markSaved: useCallback((programme: Programme, at: string) => {
			setSaved({ programme, at });
		}, []),
		recovered,
		/** Done with the message about recovered changes; `use` older ones or let them go. */
		settleRecovered: useCallback(
			(use: boolean) => {
				if (use && typeof recovered === 'object') change(recovered, 'unsaved changes');
				setRecovered('none');
			},
			[recovered, change],
		),
	};
}
