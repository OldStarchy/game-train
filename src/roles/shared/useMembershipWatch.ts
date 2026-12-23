import { useEffect, useRef } from 'react';
import type { MemberRow } from '../../backend/database.types';
import { getOwnMembership, watchMembers } from '../../backend/rooms';
import { useServices } from '../../app/services';

const POLL_MS = 5000;

/**
 * Follow this device's own membership of a room, so an approval, kick or ban
 * is noticed even if the realtime message was missed. Null when it's gone.
 */
export function useMembershipWatch(
	member: { roomId: string; userId: string } | null,
	onRow: (row: MemberRow | null) => void,
) {
	const { client } = useServices();
	const latest = useRef(onRow);
	useEffect(() => {
		latest.current = onRow;
	});
	const roomId = member?.roomId;
	const userId = member?.userId;
	useEffect(() => {
		if (roomId === undefined || userId === undefined) return;
		const effect = { cancelled: false };
		const run = () => {
			getOwnMembership(client, roomId, userId)
				.then((row) => {
					if (!effect.cancelled) latest.current(row);
				})
				.catch(() => undefined);
		};
		const stopWatching = watchMembers(client, roomId, run);
		const poll = setInterval(run, POLL_MS);
		return () => {
			effect.cancelled = true;
			clearInterval(poll);
			void stopWatching();
		};
	}, [client, roomId, userId]);
}
