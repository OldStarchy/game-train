import { expect, type Page } from '@playwright/test';
import { Given, Then, When } from './fixtures';

// --- Claude, scripted -------------------------------------------------------------------

type Block =
	{ type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: object };

/** A reply as the API streams it. */
function streamed(content: Block[]): string {
	const usage = { input_tokens: 10, output_tokens: 10 };
	const events: { type: string; [key: string]: unknown }[] = [
		{
			type: 'message_start',
			message: {
				id: 'msg_1',
				type: 'message',
				role: 'assistant',
				model: 'claude-opus-5-6',
				content: [],
				stop_reason: null,
				stop_sequence: null,
				usage,
			},
		},
		...content.flatMap((block, index) => [
			{
				type: 'content_block_start',
				index,
				content_block: block.type === 'text' ? { type: 'text', text: '' } : { ...block, input: {} },
			},
			{
				type: 'content_block_delta',
				index,
				delta:
					block.type === 'text'
						? { type: 'text_delta', text: block.text }
						: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) },
			},
			{ type: 'content_block_stop', index },
		]),
		{
			type: 'message_delta',
			delta: {
				stop_reason: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn',
				stop_sequence: null,
			},
			usage,
		},
		{ type: 'message_stop' },
	];
	return events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
}

/** Answer the host's requests to Claude with these replies, in order. */
async function script(host: Page, replies: Block[][]) {
	const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
	await host.route('https://api.anthropic.com/**', async (route) => {
		if (route.request().method() === 'OPTIONS') {
			await route.fulfill({ status: 204, headers: cors });
			return;
		}
		const reply = replies.shift();
		if (!reply) throw new Error('Claude was asked more than was scripted');
		await route.fulfill({
			status: 200,
			headers: { ...cors, 'content-type': 'text/event-stream' },
			body: streamed(reply),
		});
	});
}

const use = (name: string, input: object): Block => ({
	type: 'tool_use',
	id: `toolu_${name}`,
	name,
	input,
});

Given(
	'Claude will rename the programme to {string} and add a rule {string}',
	async ({ game }, name: string, rule: string) => {
		await script(game.host, [
			[
				use('set_fields', { name }),
				use('put', {
					part: 'rules',
					items: [
						{
							id: 'welcome',
							name: rule,
							enabled: true,
							event: { on: 'joined' },
							conditions: [],
							actions: [{ do: 'log', message: { op: 'text', value: 'Hello' } }],
						},
					],
				}),
			],
			[{ type: 'text', text: 'Renamed, with a welcome.' }],
		]);
	},
);

Given('the connection to Claude drops once', async ({ game }) => {
	// Added last, so it's asked first; the scripted replies answer after that.
	await game.host.route(
		'https://api.anthropic.com/**',
		(route) => route.abort('internetdisconnected'),
		{
			times: 4,
		},
	);
});

Given('Claude will give {string} {int} points', async ({ game }, name: string, value: number) => {
	const fixes = [{ do: 'set', of: `player:${name}`, key: 'score', value }];
	await script(game.host, [
		[use('read_game', {})],
		[use('fix_game', { label: 'points', fixes })],
		[{ type: 'text', text: 'That puts it right.' }],
	]);
});

// --- The host ---------------------------------------------------------------------------

const assistant = (host: Page) => host.getByRole('dialog', { name: 'Claude' });

When('the host gives the assistant a key', async ({ game }) => {
	await game.host.getByRole('button', { name: 'Ask Claude' }).click();
	const sheet = assistant(game.host);
	await sheet.getByLabel('Claude API key').fill('sk-ant-this-is-not-a-real-key');
	await sheet.getByRole('button', { name: 'Use this key' }).click();
});

When('the host asks Claude {string}', async ({ game }, request: string) => {
	const sheet = assistant(game.host);
	await sheet.getByRole('textbox', { name: 'Ask Claude' }).fill(request);
	await sheet.getByRole('button', { name: 'Send' }).click();
});

When('the host picks the suggestion {string}', async ({ game }, idea: string) => {
	await assistant(game.host).getByRole('button', { name: idea }).click();
});

Then('{string} is ready to edit and send', async ({ game }, request: string) => {
	const sheet = assistant(game.host);
	const box = sheet.getByRole('textbox', { name: 'Ask Claude' });
	await expect(box).toHaveValue(request);
	await expect(box).toBeFocused();
	// Still there to pick from, because nothing has been asked.
	await expect(sheet.getByRole('button', { name: request })).toBeVisible();
});

Then('Claude proposes {string}', async ({ game }, change: string) => {
	await expect(
		assistant(game.host).getByRole('region', { name: 'Proposed changes' }).getByText(change),
	).toBeVisible();
});

When('the host accepts the changes', async ({ game }) => {
	const sheet = assistant(game.host);
	await sheet.getByRole('button', { name: 'Accept' }).click();
	await expect(sheet.getByText('Changes made')).toBeVisible();
	await sheet.getByRole('button', { name: 'Close' }).click();
});

const title = (host: Page) => host.getByLabel('Programme name');

Then('the programme is still called {string}', async ({ game }, name: string) => {
	await expect(title(game.host)).toHaveValue(name);
});

Then('the programme is now called {string}', async ({ game }, name: string) => {
	await expect(title(game.host)).toHaveValue(name);
});
