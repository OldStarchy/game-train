import { expect, type Page } from '@playwright/test';
import { Given, Then, When } from './fixtures';

// --- Ready-made games ---------------------------------------------------------

Given('a host has started the ready-made game {string}', async ({ game }, name: string) => {
	const host = await game.openHost();
	await host.goto('#/host');
	await host.getByLabel('What are you playing?').selectOption({ label: name });
	await host.getByRole('button', { name: 'Create game' }).click();
	await expect(host.locator('.code')).toHaveText(/^[A-Z0-9]{5}$/);
	game.code = ((await host.locator('.code').textContent()) ?? '').trim();
});

When('the host taps {string}', async ({ game }, label: string) => {
	await game.host
		.locator('.host-controls')
		.getByRole('button', { name: label, exact: true })
		.first()
		.click();
});

When('{string} guesses {int}', async ({ game }, name: string, value: number) => {
	const page = game.player(name);
	await page.getByRole('textbox').fill(String(value));
	await page.getByRole('button', { name: 'Send' }).click();
	await expect(page.getByText(`Sent: ${String(value)}`)).toBeVisible();
});

Then('{string} is told {string}', async ({ game }, name: string, text: string) => {
	await expect(game.player(name).getByRole('heading', { name: text })).toBeVisible();
});

Then('{string} can read how to play', async ({ game }, name: string) => {
	await expect(
		game.player(name).locator('details', { hasText: 'How to play' }).locator('.guide'),
	).toBeVisible();
});

// --- Shared screens -------------------------------------------------------------

Given('a TV has asked to join', async ({ game }) => {
	const tv = await game.openTv();
	await tv.goto('./');
	await tv.getByLabel('Join a game').fill(game.code);
	await tv.getByRole('button', { name: 'Use as a shared screen' }).click();
	await expect(tv.getByText('Waiting for the host of game')).toBeVisible();
});

When('the host lets everyone in, with the TV', async ({ game }) => {
	const { host } = game;
	const waiting = game.players.length + 1;
	await expect(host.getByRole('heading', { name: `Waiting to join (${waiting})` })).toBeVisible();
	for (let left = waiting; left > 0; left--) {
		await host.getByRole('button', { name: 'Let in' }).first().click();
		await expect(host.getByRole('button', { name: 'Let in' })).toHaveCount(left - 1);
	}
	// The TV isn't a player.
	await expect(host.getByRole('heading', { name: 'Players (2)' })).toBeVisible();
});

Then('the TV shows {string}', async ({ game }, text: string) => {
	await expect(game.tv.locator('.tv-main').getByText(text, { exact: true }).first()).toBeVisible();
});

When('the host makes {string} a TV', async ({ game }, name: string) => {
	await game.host.getByRole('button', { name: `Use ${name}'s device as a shared screen` }).click();
});

Then('{string} is showing the shared screen', async ({ game }, name: string) => {
	await expect(game.player(name).locator('.tv').getByText(game.code)).toBeVisible();
});

Then("the host's controls say {string}", async ({ game }, text: string) => {
	await expect(game.host.locator('.host-controls').getByText(text)).toBeVisible();
});

Then('the host has {int} player(s)', async ({ game }, count: number) => {
	await expect(game.host.getByRole('heading', { name: `Players (${count})` })).toBeVisible();
});

// --- Changing the setup mid-game ----------------------------------------------------

When('the host removes all the {string}', async ({ game }, table: string) => {
	const setup = game.host.getByRole('region', { name: 'Setup' });
	await setup.getByRole('heading', { name: 'Content' }).click();
	await setup
		.getByRole('region', { name: table })
		.getByRole('button', { name: 'Remove all rows' })
		.click();
});

When('the host undoes the setup change {string}', async ({ game }, label: string) => {
	await game.host
		.getByRole('toolbar', { name: 'Setup changes' })
		.getByRole('button', { name: `Undo ${label}` })
		.click();
});

const control = (host: Page, label: string) =>
	host.locator('.host-controls').getByRole('button', { name: label, exact: true });

Then('the host has no {string} to tap', async ({ game }, label: string) => {
	await expect(control(game.host, label)).toHaveCount(0);
});

Then('the host has a {string} to tap', async ({ game }, label: string) => {
	await expect(control(game.host, label).first()).toBeVisible();
});
