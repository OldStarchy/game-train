import { Then } from './fixtures';

Then('screenshots are taken as {string}', async ({ game }, name: string) => {
	const dir = 'test-results/screens';
	await game.host.setViewportSize({ width: 1100, height: 900 });
	for (const [i, page] of game.players.entries()) {
		await page.screenshot({ path: `${dir}/${name}-player${String(i)}.png`, fullPage: true });
	}
	const rules = game.host.locator('details.rules-panel');
	if ((await rules.count()) > 0) {
		if (!(await rules.evaluate((d: HTMLDetailsElement) => d.open))) await rules.locator(':scope > summary').click();
		const names = rules.locator('.rule-name');
		for (let i = 0; i < (await names.count()); i++) {
			if ((await names.nth(i).getAttribute('aria-expanded')) !== 'true') await names.nth(i).click();
		}
		await rules.screenshot({ path: `${dir}/${name}-rules.png` });
	}
	await game.host.screenshot({ path: `${dir}/${name}-host.png`, fullPage: true });
	const inspector = game.host.locator('details.inspector');
	if ((await inspector.count()) === 0) return;
	if (!(await inspector.evaluate((d: HTMLDetailsElement) => d.open))) await inspector.locator(':scope > summary').click();
	await inspector.getByRole('tab', { name: 'Rules' }).click();
	await inspector.screenshot({ path: `${dir}/${name}-inspector-rules.png` });
});
