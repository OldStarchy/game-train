/**
 * The host's own Claude API key and choices. Kept on this device only: never
 * put it in a programme, a snapshot or anything sent over the network, except
 * to Anthropic.
 */
const KEY = 'game-train:claude-key';
const MODEL = 'game-train:claude-model';
const PLAYING = 'game-train:claude-hide-secrets';

function read(name: string): string | null {
	try {
		return localStorage.getItem(name);
	} catch {
		return null;
	}
}

function write(name: string, value: string | null): void {
	try {
		if (value === null) localStorage.removeItem(name);
		else localStorage.setItem(name, value);
	} catch {
		// Storage unavailable: it lasts until the page is closed.
	}
}

export const loadKey = () => read(KEY);
export const storeKey = (key: string | null) => {
	write(KEY, key);
};
export const loadModel = () => read(MODEL);
export const storeModel = (model: string) => {
	write(MODEL, model);
};
export const loadHideSecrets = () => read(PLAYING) === 'yes';
export const storeHideSecrets = (hide: boolean) => {
	write(PLAYING, hide ? 'yes' : null);
};

export function looksLikeKey(text: string): boolean {
	return /^sk-ant-[\w-]{20,}$/.test(text.trim());
}
