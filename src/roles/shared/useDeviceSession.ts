import { useState, useSyncExternalStore } from 'react';
import { useServices } from '../../app/services';
import { monotonicNow } from '../../lib/clock';
import { DeviceSession, type DeviceSnapshot } from '../../session/deviceSession';
import { SessionStore } from '../../session/sessionStore';

const IDLE: DeviceSnapshot = {
	link: 'connecting',
	room: undefined,
	roster: [],
	view: undefined,
	kicked: undefined,
	clock: undefined,
	scores: new Map(),
	pictures: {},
};

/** This device's live connection to a room it has been let into. */
export function useDeviceSession(roomId: string, userId: string) {
	const { transport } = useServices();
	const [store] = useState(
		() =>
			new SessionStore(
				() => new DeviceSession(transport.device(roomId, userId), { now: monotonicNow }),
				IDLE,
			),
	);
	const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
	return { store, snap };
}
