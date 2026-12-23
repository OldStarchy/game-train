import { useEffect, useState, type SubmitEvent } from 'react';
import {
	deleteRevision,
	getRevision,
	labelRevision,
	listRevisions,
	type RevisionSummary,
} from '../../../backend/programmes';
import { useServices } from '../../../app/services';
import { parseProgramme, type Programme } from '../../../engine/programme';
import { ShowMore } from '../../../widgets/ShowMore';
import { errorMessage } from '../../shared/messages';
import { Panel } from '../../shared/Panel';

const when = (iso: string) =>
	new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Every version saved: go back to one, or name it so it's kept. */
export function VersionsPanel({
	id,
	savedAt,
	onRestore,
}: {
	id: string;
	/** Changes with each save, so the list is read again. */
	savedAt: string;
	onRestore: (programme: Programme, from: string) => void;
}) {
	const { client } = useServices();
	const [versions, setVersions] = useState<RevisionSummary[] | undefined>(undefined);
	const [naming, setNaming] = useState<{ id: string; text: string } | null>(null);
	const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
	const [changes, setChanges] = useState(0);

	useEffect(() => {
		const effect = { cancelled: false };
		listRevisions(client, id)
			.then((list) => {
				if (!effect.cancelled) setVersions(list);
			})
			.catch((e: unknown) => {
				if (!effect.cancelled) setMessage({ error: true, text: errorMessage(e) });
			});
		return () => {
			effect.cancelled = true;
		};
	}, [client, id, savedAt, changes]);

	async function act(action: () => Promise<string | null>) {
		setMessage(null);
		try {
			const text = await action();
			if (text) setMessage({ error: false, text });
			setChanges((n) => n + 1);
		} catch (e) {
			setMessage({ error: true, text: errorMessage(e) });
		}
	}

	const restore = (v: RevisionSummary) =>
		act(async () => {
			const parsed = parseProgramme(await getRevision(client, v.id));
			if (!parsed.ok) throw new Error(parsed.error);
			const name = v.label ?? when(v.createdAt);
			onRestore(parsed.programme, name);
			return `Now editing the version from ${name}. Undo to go back, or save to keep it.`;
		});

	function saveName(e: SubmitEvent) {
		e.preventDefault();
		if (!naming) return;
		const { id: version, text } = naming;
		setNaming(null);
		void act(async () => {
			await labelRevision(client, version, text.trim() || null);
			return null;
		});
	}

	return (
		<Panel
			title="Versions"
			hint="Go back to an earlier save"
			collapsible
			className="versions-panel"
		>
			<p className="muted">
				Every save is kept as a version, up to the last 30. Name one to make it a save point, which
				stays until you delete it.
			</p>
			{message && (
				<p role={message.error ? 'alert' : 'status'} className={message.error ? 'error' : ''}>
					{message.text}
				</p>
			)}
			{versions === undefined && !message && <p className="muted">Loading…</p>}
			{versions && (
				<ShowMore items={versions} limit={6} noun="versions" pinned={(v) => v.label !== null}>
					{(visible) => (
						<ul className="versions" aria-label="Versions">
							{visible.map((v) => (
								<li key={v.id}>
									<span className="version-name">
										{v.label && <strong>{v.label}</strong>}
										<span className={v.label ? 'muted small' : ''}>
											{when(v.createdAt)}
											{v === versions[0] && ' (latest)'}
										</span>
									</span>
									{naming?.id === v.id ? (
										<form className="row" onSubmit={saveName}>
											<input
												aria-label="Name for this version"
												autoFocus
												value={naming.text}
												maxLength={60}
												onChange={(e) => {
													setNaming({ id: v.id, text: e.target.value });
												}}
											/>
											<button type="submit" className="small">
												OK
											</button>
										</form>
									) : (
										<span className="actions">
											<button
												type="button"
												className="secondary small"
												onClick={() => void restore(v)}
											>
												Go back to this
											</button>
											<button
												type="button"
												className="link small"
												onClick={() => {
													setNaming({ id: v.id, text: v.label ?? '' });
												}}
											>
												{v.label ? 'Rename' : 'Name'}
											</button>
											{v.label && (
												<button
													type="button"
													className="link small"
													aria-label={`Delete version ${v.label}`}
													onClick={() =>
														void act(async () => {
															await deleteRevision(client, v.id);
															return null;
														})
													}
												>
													Delete
												</button>
											)}
										</span>
									)}
								</li>
							))}
						</ul>
					)}
				</ShowMore>
			)}
		</Panel>
	);
}
