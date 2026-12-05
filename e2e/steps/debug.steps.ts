import { Then } from './fixtures';

Then('screenshots are taken as {string}', async ({ game }, name: string) => {
	const dir = 'test-results/screens';
	await game.host.setViewportSize({ width: 1100, height: 900 });
	await game.host.screenshot({ path: `${dir}/${name}-host.png`, fullPage: true });
	for (const [i, page] of game.players.entries()) {
		await page.screenshot({ path: `${dir}/${name}-player${String(i)}.png`, fullPage: true });
	}
	const inspector = game.host.locator('details.inspector');
	if ((await inspector.count()) === 0) return;
	if (!(await inspector.evaluate((d: HTMLDetailsElement) => d.open))) {
		await inspector.locator('summary').click();
	}
	for (const tab of ['Players', 'Tags', 'Data', 'Player view']) {
		await inspector.getByRole('tab', { name: tab }).click();
		await inspector.screenshot({ path: `${dir}/${name}-inspector-${tab.replace(' ', '-')}.png` });
	}
});
