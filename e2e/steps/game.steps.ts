import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { expectConnected } from './gameNight';
import { Given, Then, When } from './fixtures';

// --- Setting up -------------------------------------------------------------

Given('a host has created a game called {string}', async ({ game }, name: string) => {
	const host = await game.openHost();
	await host.goto('#/host');
	await host.getByLabel('Game name').fill(name);
	await host.getByRole('button', { name: 'Create game' }).click();
	await expect(host.locator('.code')).toHaveText(/^[A-Z0-9]{5}$/);
	game.code = ((await host.locator('.code').textContent()) ?? '').trim();
});

Given('{string} and {string} have asked to join', async ({ game }, a: string, b: string) => {
	for (const name of [a, b]) {
		const page = await game.openPlayer(name);
		await page.goto(`#/join/${game.code}`);
		await page.getByLabel('Your name').fill(name);
		await page.getByRole('button', { name: 'Join' }).click();
		await expect(page.getByRole('heading', { name: 'Waiting for the host' })).toBeVisible();
	}
});

When('the host lets everyone in', async ({ game }) => {
	const { host } = game;
	const waiting = game.players.length;
	await expect(host.getByRole('heading', { name: `Waiting to join (${waiting})` })).toBeVisible();
	for (let left = waiting; left > 0; left--) {
		await host.getByRole('button', { name: 'Let in' }).first().click();
		await expect(host.getByRole('button', { name: 'Let in' })).toHaveCount(left - 1);
	}
});

Then('{string} and {string} are in the game', async ({ game }, a: string, b: string) => {
	for (const name of [a, b]) {
		await expect(game.player(name).getByRole('heading', { name: "You're in!" })).toBeVisible();
	}
});

Then('everyone is connected', async ({ game }) => {
	for (const page of [game.host, ...game.players]) await expectConnected(page);
	// The host hears from every player (heartbeats over their own topics)...
	await expect(game.host.locator('.members .dot.online')).toHaveCount(game.players.length);
	// ...and every player gets the roster the host broadcasts.
	for (const page of game.players) {
		await expect(page.locator('.roster li')).toHaveCount(game.players.length);
	}
});

// --- Buzzer -------------------------------------------------------------------

When('the host shows a buzzer', async ({ game }) => {
	await game.host.getByRole('tab', { name: 'Buzzer' }).click();
	await game.host.getByRole('button', { name: 'Show buzzer' }).click();
	for (const page of game.players) await expect(page.locator('.buzzer')).toHaveText('BUZZ');
});

When('{string} buzzes', async ({ game }, name: string) => {
	await game.player(name).locator('.buzzer').click();
	// Space the presses out well beyond clock calibration error.
	await game.player(name).waitForTimeout(150);
});

Then('the host sees that {string} buzzed first', async ({ game }, name: string) => {
	await expect(game.host.locator('.results li.winner')).toContainText(name);
});

Then(
	'the host sees how far behind {string} {string} buzzed',
	async ({ game }, _winner: string, name: string) => {
		await expect(game.host.locator('.results li', { hasText: name })).toContainText(/\+\d+ ms/);
	},
);

Then("{string}'s buzzer says {string}", async ({ game }, name: string, text: string) => {
	await expect(game.player(name).locator('.buzzer')).toHaveText(text);
});

When('the host marks {string} correct', async ({ game }, name: string) => {
	await game.host.getByRole('button', { name: `Correct: +1 ${name}` }).click();
});

When('the host clears the screens', async ({ game }) => {
	await game.host.getByRole('button', { name: 'Clear screens' }).click();
});

Then(
	'every player sees that {string} has {int} point(s)',
	async ({ game }, name: string, points: number) => {
		for (const page of game.players) {
			await expect(page.getByRole('heading', { name: "You're in!" })).toBeVisible();
			await expect(page.locator('.roster li', { hasText: name }).locator('.score')).toHaveText(
				String(points),
			);
		}
	},
);

// --- Questions ---------------------------------------------------------------------

When('the host asks {string}', async ({ game }, question: string) => {
	await game.host.getByRole('tab', { name: 'Answer' }).click();
	await game.host.getByLabel('Question').fill(question);
	await game.host.getByRole('button', { name: 'Show answer' }).click();
	for (const page of game.players) await expect(page.getByText(question)).toBeVisible();
});

When('{string} answers {string}', async ({ game }, name: string, answer: string) => {
	const page = game.player(name);
	await page.locator('#answer').fill(answer);
	await page.getByRole('button', { name: 'Send' }).click();
	await expect(page.getByText(`Sent: “${answer}”`)).toBeVisible();
});

Then('the host sees the answer {string}', async ({ game }, answer: string) => {
	await expect(game.host.locator('.results')).toContainText(answer);
});

Then('{string} cannot see the answer {string}', async ({ game }, name: string, answer: string) => {
	await expect(game.player(name).getByText(answer)).toHaveCount(0);
});

// --- Moderation ----------------------------------------------------------------------

When('the host kicks {string}', async ({ game }, name: string) => {
	await game.host
		.locator('.members li', { hasText: name })
		.getByRole('button', { name: 'Kick' })
		.click();
});

Then('{string} is told they have been removed', async ({ game }, name: string) => {
	await expect(
		game.player(name).getByRole('heading', { name: "You've been removed" }),
	).toBeVisible();
});

Then("{string} is no longer in the host's player list", async ({ game }, name: string) => {
	await expect(game.host.locator('.members li', { hasText: name })).toHaveCount(0);
});

// --- Drafts and editing ------------------------------------------------------------

When('{string} types {string} without sending it', async ({ game }, name: string, text: string) => {
	await game.player(name).locator('#answer').fill(text);
});

Then('the host sees that {string} is writing an answer', async ({ game }, name: string) => {
	// "typing…" while keys are being pressed, "unsent text" once they pause.
	await expect(game.host.locator('.results li', { hasText: name })).toContainText(
		/typing…|unsent text/,
	);
});

When('the host tries to show a buzzer', async ({ game }) => {
	await game.host.getByRole('tab', { name: 'Buzzer' }).click();
	await game.host.getByRole('button', { name: 'Show buzzer' }).click();
});

Then('the host is warned that {string} has unsent text', async ({ game }, name: string) => {
	await expect(game.host.locator('.confirm')).toContainText(name);
	await expect(game.host.locator('.confirm')).toContainText('not sent');
});

When('the host shows it anyway', async ({ game }) => {
	await game.host.getByRole('button', { name: /anyway/ }).click();
});

When('the host edits the question to {string}', async ({ game }, question: string) => {
	await game.host.getByRole('button', { name: 'Edit' }).click();
	await game.host.getByLabel('Question').fill(question);
	await game.host.getByRole('button', { name: 'Update (keep answers)' }).click();
});

Then('{string} sees the question {string}', async ({ game }, name: string, question: string) => {
	await expect(game.player(name).locator('.widget-prompt')).toHaveText(question);
});

Then('{string} still has {string} typed', async ({ game }, name: string, text: string) => {
	await expect(game.player(name).locator('#answer')).toHaveValue(text);
});

Then('{string} still has {string} sent', async ({ game }, name: string, text: string) => {
	await expect(game.player(name).getByText(`Sent: “${text}”`)).toBeVisible();
});

// --- Teams and tags ------------------------------------------------------------------

When('the host makes teams {string}', async ({ game }, names: string) => {
	await game.host.getByLabel('Team names, separated by commas').fill(names);
	await game.host.getByRole('button', { name: 'Make teams' }).click();
});

When('the host puts {string} on team {string}', async ({ game }, name: string, team: string) => {
	await game.host.getByLabel(`team for ${name}`, { exact: true }).selectOption({ label: team });
});

Then('{string} sees {string}', async ({ game }, name: string, text: string) => {
	await expect(game.player(name).getByText(text, { exact: true })).toBeVisible();
});

When('the host shows a buzzer to players tagged {string}', async ({ game }, selector: string) => {
	const { host } = game;
	await host.getByRole('tab', { name: 'Buzzer' }).click();
	await host.getByRole('radio', { name: 'Tags', exact: true }).click();
	await host.getByLabel('Tag selector').fill(selector);
	await host.getByRole('button', { name: 'Show buzzer' }).click();
});

Then('{string} has no buzzer', async ({ game }, name: string) => {
	await expect(game.player(name).getByRole('heading', { name: "You're in!" })).toBeVisible();
	await expect(game.player(name).locator('.buzzer')).toHaveCount(0);
});

When('the host gives team {string} a point', async ({ game }, team: string) => {
	await game.host.getByRole('button', { name: `Add 1 to Points of team::${team}` }).click();
});

Then(
	'every player sees that team {string} has {int} point(s)',
	async ({ game }, team: string, points: number) => {
		for (const page of game.players) {
			const board = await scoreboard(page);
			await expect(teamRow(board, team).getByRole('cell').last()).toHaveText(String(points));
		}
	},
);

When(
	'the host adds a tag {string} that only its holders can see',
	async ({ game }, tag: string) => {
		await game.host.getByLabel('New tag').fill(tag);
		await game.host.getByLabel('Who can see it').selectOption('self');
		await game.host.getByRole('button', { name: 'Add tag' }).click();
	},
);

When('the host gives {string} the tag {string}', async ({ game }, name: string, tag: string) => {
	await game.host
		.getByRole('group', { name: `Tags for ${name}` })
		.getByRole('button', { name: tag, exact: true })
		.click();
});

Then('{string} sees that they are {string}', async ({ game }, name: string, tag: string) => {
	await expect(game.player(name).getByRole('region', { name: 'You are' })).toContainText(tag);
});

Then('{string} cannot see {string}', async ({ game }, name: string, text: string) => {
	await expect(game.player(name).getByText(text)).toHaveCount(0);
});

// --- Different prompts for different players ----------------------------------------

/** Fill the composer with a buzzer or a message for one player. */
async function compose(page: Page, kind: 'Buzzer' | 'Message', name: string, text?: string) {
	await page.getByRole('tab', { name: kind }).click();
	if (text !== undefined) await page.getByLabel('Message', { exact: true }).fill(text);
	await page.getByRole('radio', { name: 'Choose players' }).click();
	const targets = page.locator('fieldset.targets');
	// The composer remembers who was chosen last time.
	const chosen = targets.locator('.chip[aria-pressed="true"]');
	while ((await chosen.count()) > 0) await chosen.first().click();
	await targets.getByRole('button', { name }).click();
}

When('the host shows a buzzer to {string}', async ({ game }, name: string) => {
	await compose(game.host, 'Buzzer', name);
	await game.host.getByRole('button', { name: 'Show buzzer' }).click();
});

When(
	'the host shows the message {string} to {string}',
	async ({ game }, text: string, name: string) => {
		await compose(game.host, 'Message', name, text);
		await game.host.getByRole('button', { name: 'Show message' }).click();
	},
);

When(
	'the host adds the message {string} for {string} to the next scene',
	async ({ game }, text: string, name: string) => {
		await compose(game.host, 'Message', name, text);
		await game.host.getByRole('button', { name: 'Add to next scene' }).click();
	},
);

When('the host adds a buzzer for {string} to the next scene', async ({ game }, name: string) => {
	await compose(game.host, 'Buzzer', name);
	await game.host.getByRole('button', { name: 'Add to next scene' }).click();
});

When('the host publishes the scene', async ({ game }) => {
	await game.host.getByRole('button', { name: /^Publish scene/ }).click();
});

// --- Inspector -------------------------------------------------------------------------

When(
	'the host sets {string} of {string} to {string} in the inspector',
	async ({ game }, key: string, subject: string, value: string) => {
		const { host } = game;
		const inspector = host.locator('details.inspector');
		if (!(await inspector.evaluate((d: HTMLDetailsElement) => d.open))) {
			await inspector.locator(':scope > summary').click();
		}
		await inspector.getByRole('tab', { name: 'Data' }).click();
		await inspector.getByLabel('For', { exact: true }).selectOption({ label: subject });
		await inspector.getByLabel('Key', { exact: true }).fill(key);
		await inspector.getByLabel('Value', { exact: true }).fill(value);
		await inspector.getByRole('button', { name: 'Add entry' }).click();
	},
);

// --- Long scoreboards ------------------------------------------------------------------

/** The Teams scoreboard, opened if a prompt has folded it to one line. */
async function scoreboard(page: Page) {
	const board = page.getByRole('region', { name: 'Teams' });
	const folded = board.locator('.info-summary[aria-expanded="false"]');
	if ((await folded.count()) > 0) await folded.click();
	return board;
}

function teamRow(board: Locator, team: string) {
	return board
		.locator('tbody tr')
		.filter({ has: board.page().getByRole('cell', { name: team, exact: true }) });
}

Then(
	'{string} sees the top {int} teams and their own team {string} below them',
	async ({ game }, name: string, top: number, team: string) => {
		const board = await scoreboard(game.player(name));
		const rows = board.locator('tbody tr');
		await expect(rows).toHaveCount(top + 1);
		await expect(rows.last()).toHaveAttribute('aria-current', 'true');
		await expect(rows.last().getByRole('cell', { name: team, exact: true })).toBeVisible();
	},
);

When('{string} shows all teams', async ({ game }, name: string) => {
	const board = await scoreboard(game.player(name));
	await board.getByRole('button', { name: /^Show all/ }).click();
});

Then('{string} sees {int} teams on the scoreboard', async ({ game }, name: string, n: number) => {
	const board = await scoreboard(game.player(name));
	await expect(board.locator('tbody tr')).toHaveCount(n);
});

// --- Rules -----------------------------------------------------------------------------

async function openRules(page: Page) {
	const panel = page.locator('details.rules-panel');
	if (!(await panel.evaluate((d: HTMLDetailsElement) => d.open))) {
		await panel.locator(':scope > summary').click();
	}
	return panel;
}

When('the host adds the example rule {string}', async ({ game }, title: string) => {
	const panel = await openRules(game.host);
	await panel.getByRole('combobox', { name: 'Add an example' }).selectOption({ label: title });
});

When('the host applies the rules', async ({ game }) => {
	const panel = await openRules(game.host);
	await panel.getByRole('button', { name: 'Apply changes' }).click();
	await expect(panel.getByRole('button', { name: 'Apply changes' })).toHaveCount(0);
});

When('the host presses the {string} button', async ({ game }, label: string) => {
	await game.host
		.getByRole('group', { name: 'Rule buttons' })
		.getByRole('button', { name: label, exact: true })
		.click();
});
