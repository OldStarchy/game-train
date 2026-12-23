import { Then } from './fixtures';
Then('captured as {string}', async ({ game }, name: string) => {
	const shot = (n: string, p = game.host) => p.screenshot({ path: `test-results/screens/${n}.png`, fullPage: true });
	await game.host.waitForTimeout(500);
	await shot(`${name}-host`);
	await shot(`${name}-tv`, game.tv);
	await shot(`${name}-phone`, game.players[0]);
	console.log('OVERFLOW', await game.host.evaluate(() => document.documentElement.scrollWidth - window.innerWidth));
});
Then('dashboard captured', async ({ game }) => {
	await game.host.goto('#/host/programmes');
	await game.host.getByText('Ready-made', { exact: false }).first().waitFor();
	await game.host.screenshot({ path: 'test-results/screens/list.png', fullPage: true });
	await game.host.getByRole('button', { name: 'Make a copy of Quiz night' }).click();
	await game.host.getByLabel('Programme name').waitFor();
	await game.host.screenshot({ path: 'test-results/screens/editor.png', fullPage: true });
});
