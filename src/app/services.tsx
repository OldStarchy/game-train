import { createContext, useContext, type ReactNode } from 'react';
import { createBackendClient, type BackendConfig, type Client } from '../backend/client';
import { SupabaseTransport } from '../transport/supabase';
import type { Transport } from '../transport/types';

export interface Services {
	client: Client;
	transport: Transport;
	config: BackendConfig;
}

const ServicesContext = createContext<Services | null>(null);

export function createServices(config: BackendConfig, identity?: string): Services {
	const client = createBackendClient(config, identity);
	const transport = new SupabaseTransport(
		client,
		import.meta.env.DEV
			? (topic, payload) => {
					console.warn('Dropped invalid message', topic, payload);
				}
			: undefined,
	);
	return { client, transport, config };
}

let screen: Services | undefined;

/**
 * Services for a shared screen, signed in separately, so one browser can be
 * the host (or a player) and a screen at once.
 */
export function screenServices(main: Services): Services {
	screen ??= createServices(main.config, 'screen');
	return screen;
}

export function ServicesProvider({
	services,
	children,
}: {
	services: Services;
	children: ReactNode;
}) {
	return <ServicesContext value={services}>{children}</ServicesContext>;
}

export function useServices(): Services {
	const services = useContext(ServicesContext);
	if (!services) throw new Error('useServices outside ServicesProvider');
	return services;
}
