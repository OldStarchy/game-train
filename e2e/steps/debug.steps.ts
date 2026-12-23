import { Then } from './fixtures';

Then('the host page is captured as {string}', async ({ game }, name: string) => {
	await game.host.setViewportSize({ width: 1100, height: 900 });
	await game.host.screenshot({ path: `test-results/screens/${name}.png`, fullPage: true });
});
