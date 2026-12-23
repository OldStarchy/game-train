import { expect } from '@playwright/test';
import { Given, Then, When } from './fixtures';

// --- Programmes ------------------------------------------------------------------------

Given('a host has a new programme called {string}', async ({ game }, name: string) => {
	const host = await game.openHost();
	await host.goto('#/host/programmes');
	await host.getByLabel('New programme').fill(name);
	await host.getByRole('button', { name: 'Create programme' }).click();
	await expect(host.getByLabel('Programme name')).toHaveValue(name);
});

When('the host saves the programme', async ({ game }) => {
	await game.host.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(game.host.getByRole('button', { name: 'Saved', exact: true })).toBeVisible();
});

When('the host starts rehearsing', async ({ game }) => {
	await game.host.getByRole('button', { name: 'Start rehearsing' }).click();
	await expect(game.host.getByRole('article', { name: "Ava's phone" })).toBeVisible();
});

When('the host stops rehearsing', async ({ game }) => {
	await game.host.getByRole('button', { name: 'Stop rehearsing' }).click();
	await expect(game.host.getByRole('button', { name: 'Start rehearsing' })).toBeVisible();
});

When('pretend player {string} buzzes', async ({ game }, name: string) => {
	await game.host
		.getByRole('article', { name: `${name}'s phone` })
		.locator('.buzzer')
		.click();
});

Then(
	'the inspector shows {string} with a {string} of {string}',
	async ({ game }, name: string, key: string, value: string) => {
		const inspector = game.host.locator('details.inspector');
		if (!(await inspector.evaluate((d: HTMLDetailsElement) => d.open))) {
			await inspector.locator(':scope > summary').click();
		}
		await inspector.getByRole('tab', { name: 'Data' }).click();
		await expect(inspector.getByLabel(`${name} ${key}`, { exact: true })).toHaveValue(value);
	},
);

When('the host starts a game from the programme', async ({ game }) => {
	const { host } = game;
	await host.getByRole('button', { name: 'Start a game with this' }).click();
	await expect(host.locator('.code')).toHaveText(/^[A-Z0-9]{5}$/);
	game.code = ((await host.locator('.code').textContent()) ?? '').trim();
});

When('the host adds {int} pretend player(s)', async ({ game }, count: number) => {
	for (let i = 0; i < count; i++) {
		await game.host.getByRole('button', { name: 'One more pretend player' }).click();
	}
	await expect(game.host.getByRole('article', { name: /'s phone$/ })).toHaveCount(count);
});
