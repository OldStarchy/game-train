import { Then } from './fixtures';

Then('the host page is captured as {string}', async ({ game }, name: string) => {
	const { host } = game;
	const shot = (n: string) => host.screenshot({ path: `test-results/screens/${n}.png`, fullPage: true });
	await shot(`${name}-closed`);
	const add = host.locator('details.rules-panel');
	await add.locator(':scope > summary').click();
	await add.getByRole('combobox', { name: 'Add an example' }).selectOption({ index: 1 });
	await host.evaluate(() => {
		document.querySelectorAll('details').forEach((d) => (d.open = true));
	});
	await shot(`${name}-open`);
	const wide = await host.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
	console.log('OVERFLOW', wide);
	await host.goto('#/host');
	await host.getByLabel('Game name').waitFor();
	await shot(`${name}-dash`);
});
