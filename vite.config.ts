/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';

/**
 * A strict Content Security Policy for the built site (docs/design.md,
 * "Security"). Scripts load only from this site, and requests go only to our
 * Supabase project and Anthropic's API, so even injected code couldn't send a
 * host's API key anywhere else. Not in development, where Vite needs more.
 */
function contentSecurityPolicy(supabaseUrl: string | undefined): Plugin {
	const supabase = supabaseUrl
		? [new URL(supabaseUrl).origin, new URL(supabaseUrl).origin.replace(/^http/, 'ws')]
		: [];
	const policy = [
		"default-src 'self'",
		"script-src 'self'",
		// React's style attributes and Font Awesome's stylesheet are inline.
		"style-src 'self' 'unsafe-inline'",
		"img-src 'self' data: blob:",
		`connect-src ${["'self'", ...supabase, 'https://api.anthropic.com'].join(' ')}`,
		"object-src 'none'",
		"base-uri 'none'",
		"form-action 'self'",
	].join('; ');
	return {
		name: 'content-security-policy',
		apply: 'build',
		transformIndexHtml: () => [
			{
				tag: 'meta',
				attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
				injectTo: 'head-prepend',
			},
		],
	};
}

// GitHub Pages serves the site from /<repo>/; hash routing handles the rest.
export default defineConfig(({ mode }) => ({
	base: '/game-train/',
	plugins: [
		react(),
		contentSecurityPolicy(loadEnv(mode, import.meta.dirname, 'VITE_').VITE_SUPABASE_URL),
	],
	test: {
		environment: 'node',
		include: ['src/**/*.test.{ts,tsx}', 'supabase/tests/**/*.test.ts'],
	},
}));
