import { expect, type Page } from '@playwright/test';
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

// --- Taking things back -----------------------------------------------------------------

const editBar = (host: Page) => host.getByRole('toolbar', { name: 'Editing' });

When('the host undoes {string}', async ({ game }, label: string) => {
	await editBar(game.host)
		.getByRole('button', { name: `Undo ${label}` })
		.click();
});

When('the host redoes {string}', async ({ game }, label: string) => {
	await editBar(game.host)
		.getByRole('button', { name: `Redo ${label}` })
		.click();
});

const rule = (host: Page, name: string) =>
	host.locator('.rules-panel .rule-list').getByRole('button', { name, exact: true });

/** Rules are listed inside a panel that a reload closes. */
async function showRules(host: Page) {
	const panel = host.locator('details.rules-panel');
	if (!(await panel.evaluate((d: HTMLDetailsElement) => d.open))) {
		await panel.locator(':scope > summary').click();
	}
}

Then('the programme has the rule {string}', async ({ game }, name: string) => {
	await showRules(game.host);
	await expect(rule(game.host, name)).toBeVisible();
});

Then('the programme has no rule {string}', async ({ game }, name: string) => {
	await showRules(game.host);
	await expect(rule(game.host, name)).toHaveCount(0);
});

When('the programme editor is reloaded without saving', async ({ game }) => {
	const { host } = game;
	await expect(host.getByText('Unsaved changes')).toBeVisible();
	host.once('dialog', (dialog) => void dialog.accept());
	await host.reload();
});

Then('the host is told unsaved changes were picked up', async ({ game }) => {
	await expect(game.host.getByText("Picked up changes you hadn't saved")).toBeVisible();
});

When('the host goes back to the first version', async ({ game }) => {
	const panel = game.host.locator('details.versions-panel');
	await panel.locator(':scope > summary').click();
	const versions = panel.getByRole('list', { name: 'Versions' }).getByRole('listitem');
	await expect(versions).toHaveCount(2);
	await versions.last().getByRole('button', { name: 'Go back to this' }).click();
	await expect(panel.getByRole('status')).toContainText('Now editing the version from');
});
