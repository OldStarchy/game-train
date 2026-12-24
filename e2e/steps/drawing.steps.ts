import { expect, type Page } from '@playwright/test';
import { Then, When } from './fixtures';

// --- Drawing ----------------------------------------------------------------------------

When('{string} draws a line and sends it', async ({ game }, name: string) => {
	const page = game.player(name);
	const paper = page.getByRole('img', { name: 'Your drawing' });
	const box = await paper.boundingBox();
	if (!box) throw new Error('No paper');
	await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.6, { steps: 8 });
	await page.mouse.up();
	await page.getByRole('button', { name: 'Send drawing' }).click();
	await expect(page.getByRole('button', { name: 'Sent', exact: true })).toBeVisible();
});

/** Drawings with something on them: blank paper means the strokes never came. */
const drawings = (page: Page, within: string) =>
	page
		.locator(within)
		.locator('.picture')
		.filter({ has: page.locator('path') });

Then('the TV shows {int} drawings', async ({ game }, count: number) => {
	await expect(drawings(game.tv, '.tv-main')).toHaveCount(count);
});

When('{string} taps {string}', async ({ game }, name: string, label: string) => {
	await game.player(name).getByRole('button', { name: label }).first().click();
});

// --- The recap ---------------------------------------------------------------------------

async function openRecap(host: Page) {
	const panel = host.locator('details.recap-panel');
	if (!(await panel.evaluate((d: HTMLDetailsElement) => d.open))) {
		await panel.locator(':scope > summary').click();
	}
	return panel;
}

When('the host shows everyone the recap', async ({ game }) => {
	const panel = await openRecap(game.host);
	await panel.getByRole('button', { name: 'Show everyone the recap' }).click();
});

When('the host puts the recap away', async ({ game }) => {
	const panel = await openRecap(game.host);
	await panel.getByRole('button', { name: 'Put the recap away' }).click();
});

const recap = (page: Page) => page.getByRole('region', { name: 'What happened' });

Then('{string} sees {string} in the recap', async ({ game }, name: string, text: string) => {
	await expect(recap(game.player(name)).getByText(text)).toBeVisible();
});

Then(
	'{string} sees {string} in the recap, with a drawing',
	async ({ game }, name: string, text: string) => {
		const line = recap(game.player(name)).getByRole('listitem').filter({ hasText: text });
		await expect(line).toBeVisible();
		await expect(line.locator('.picture path')).toHaveCount(1);
	},
);

Then("{string} can't see the recap", async ({ game }, name: string) => {
	await expect(recap(game.player(name))).toHaveCount(0);
});

Then('the TV recap says {string}', async ({ game }, text: string) => {
	await expect(game.tv.locator('.tv-recap').getByText(text)).toBeVisible();
});

When('the host ends the game', async ({ game }) => {
	await game.host.getByRole('button', { name: 'End game' }).click();
	await game.host.getByRole('button', { name: 'Tap again to end the game' }).click();
	await expect(game.host.getByText('This game has ended')).toBeVisible();
});

When('the host tells only {string} {string}', async ({ game }, name: string, text: string) => {
	const { host } = game;
	await host.getByRole('tab', { name: 'Message' }).click();
	await host.getByLabel('Message', { exact: true }).fill(text);
	await host.getByRole('radio', { name: 'Choose players' }).click();
	await host.locator('.targets').getByRole('button', { name }).click();
	await host.getByRole('button', { name: 'Show message' }).click();
	await expect(game.player(name).getByText(text)).toBeVisible();
});
