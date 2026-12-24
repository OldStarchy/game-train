import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { QrCode } from '../../app/components/QrCode';
import { joinUrl } from '../../app/joinUrl';
import { assertNever } from '../../lib/assertNever';
import type { View } from '../../protocol/messages';
import type { JoinCode } from '../../protocol/role';
import { CustomWidgetView } from '../../widgets/CustomWidgetView';
import { Picture } from '../../widgets/Picture';
import { RecapEntries } from '../../widgets/RecapView';
import { InfoBlockView } from '../../widgets/InfoBlockView';

type SharedView = Extract<View, { screen: 'shared' }>;

const SMALLEST = 0.35;

/**
 * Shrinks the text until everything fits: nobody can scroll a TV, and
 * programmes decide how much is on it. Measured after every render, and when
 * the screen itself changes size.
 */
function useFit() {
	const ref = useRef<HTMLDivElement>(null);
	const fit = () => {
		const el = ref.current;
		if (!el) return;
		let scale = 1;
		el.style.setProperty('--fit', '1');
		while (
			scale > SMALLEST &&
			(el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)
		) {
			scale *= 0.93;
			el.style.setProperty('--fit', String(scale));
		}
	};
	useLayoutEffect(fit);
	useLayoutEffect(() => {
		if (!ref.current || typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(fit);
		observer.observe(ref.current);
		return () => {
			observer.disconnect();
		};
	}, []);
	return ref;
}

/**
 * What the room looks at: a TV, a laptop, or a small preview of one. Sized in
 * container units, so it looks the same at any size. Nothing on it can be
 * tapped; it's read from across the room.
 */
export function SharedScreen({
	view,
	code,
	players,
}: {
	view: SharedView | null;
	/** How to join, shown large until something is on, then small. */
	code: JoinCode | null;
	players: readonly { userId: string; name: string; avatar: string | null }[];
}) {
	const content = view?.content ?? null;
	const stage = useFit();
	return (
		<div className="tv">
			<div className="tv-stage" ref={stage}>
				{view?.recap ? (
					<div className="tv-main tv-recap">
						<p className="cw-text cw-large">What happened</p>
						<RecapEntries entries={view.recap.entries} />
						{view.recap.pages > 1 && (
							<p className="cw-text ink-muted">
								{view.recap.page + 1} of {view.recap.pages}
							</p>
						)}
					</div>
				) : content ? (
					<div className="tv-main">
						<Content content={content} buzzed={view?.buzzed ?? null} />
					</div>
				) : (
					<Lobby code={code} players={players} />
				)}
				{view && view.info.length > 0 && (
					<div className="tv-info">
						{view.info.map((b) => (
							<InfoBlockView key={b.id} block={b} />
						))}
					</div>
				)}
				{content && code && (
					<p className="tv-code">
						Join: <strong>{code}</strong>
					</p>
				)}
			</div>
		</div>
	);
}

function Lobby({
	code,
	players,
}: {
	code: JoinCode | null;
	players: readonly { userId: string; name: string; avatar: string | null }[];
}) {
	return (
		<div className="tv-main tv-lobby">
			{code ? (
				<>
					<QrCode value={joinUrl(code, window.location.origin, import.meta.env.BASE_URL)} />
					<p className="cw-text cw-large">Scan to join, or enter the code</p>
					<p className="cw-text cw-huge">{code}</p>
				</>
			) : (
				<p className="cw-text cw-large">Waiting for the host…</p>
			)}
			{players.length > 0 && (
				<ul className="tv-players" aria-label="Players">
					{players.map((p) => (
						<li key={p.userId}>
							{p.avatar ? `${p.avatar} ` : ''}
							{p.name}
						</li>
					))}
				</ul>
			)}
		</div>
	);
}

function Content({
	content,
	buzzed,
}: {
	content: NonNullable<SharedView['content']>;
	buzzed: string | null;
}): ReactNode {
	switch (content.kind) {
		case 'custom':
			return <CustomWidgetView nodes={content.children} />;
		case 'text':
			return (
				<>
					{content.title && <p className="cw-text cw-huge">{content.title}</p>}
					<p className="cw-text cw-large">{content.body}</p>
				</>
			);
		case 'flash':
			return (
				<div className={`tv-flash flash-${content.color} pattern-${content.pattern}`}>
					{content.label && <p className="cw-text cw-huge">{content.label}</p>}
				</div>
			);
		case 'buzzer':
			return (
				<>
					{content.label && <p className="cw-text cw-huge">{content.label}</p>}
					<p className={buzzed ? 'cw-text cw-huge ink-yellow' : 'cw-text cw-large ink-muted'}>
						{buzzed ? `${buzzed} buzzed first!` : 'Buzzers are open'}
					</p>
				</>
			);
		case 'drawing':
			return (
				<>
					<p className="cw-text cw-huge">{content.prompt}</p>
					<p className="cw-text cw-large ink-muted">Draw it on your phone</p>
				</>
			);
		case 'picture':
			return (
				<>
					{content.caption && <p className="cw-text cw-large">{content.caption}</p>}
					<Picture id={content.picture} />
				</>
			);
		case 'text-input':
		case 'number-input':
			return (
				<>
					<p className="cw-text cw-huge">{content.prompt}</p>
					<p className="cw-text cw-large ink-muted">Answer on your phone</p>
				</>
			);
		case 'choice':
			return (
				<>
					<p className="cw-text cw-huge">{content.prompt}</p>
					<ul className="tv-options">
						{content.options.map((option, i) => (
							// Options are positional; the index is their identity.
							<li key={i} className="cw-text cw-large">
								{option}
							</li>
						))}
					</ul>
				</>
			);
		default:
			return assertNever(content);
	}
}
