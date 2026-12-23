import { Then } from './fixtures';
Then('captured as {string}', async ({ game }, name: string) => {
	await game.host.waitForTimeout(400);
	await game.host.screenshot({ path: `test-results/screens/${name}-full.png`, fullPage: true });
	await game.host.getByRole('region', { name: 'Setup' }).getByRole('heading', { name: 'Widgets' }).scrollIntoViewIfNeeded();
	await game.host.screenshot({ path: `test-results/screens/${name}.png` });
});
