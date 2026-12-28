import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { binance, coinbase } from './exchanges.ts';

const EXAMPLE = readFileSync(new URL('../web/public/example.csv', import.meta.url));
const problems = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const found: string[] = [];
  problems.set(page, found);
  page.on('pageerror', (error) => found.push(error.message));
  page.on('console', (message) => message.type() === 'error' && found.push(message.text()));
});
test.afterEach(async ({ page }) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'nothing sticks out sideways').toBeLessThanOrEqual(0);
  expect(problems.get(page), 'nothing is wrong in the console').toEqual([]);
});

async function open(page: Page, name = 'example.csv', buffer: Buffer = EXAMPLE) {
  await page.goto('/recordings');
  await page.getByTestId('file').setInputFiles({ name, mimeType: 'text/plain', buffer });
}

test('the first page shows what one lost message does', async ({ page }) => {
  await page.goto('/');
  const yours = page.locator('.ladder').first();
  const real = page.locator('.ladder').last();
  await expect(yours).toContainText('0.02');
  await expect(real).toContainText('0.04');
  await page.getByLabel('Lose message 106').uncheck();
  await expect(yours).toContainText('0.04');
  await expect(page.getByText('Both books agree.')).toBeVisible();
  await page.getByLabel('Lose message 106').check();
  await page.getByRole('button', { name: /^105/ }).click();
  await expect(page.getByText('Both books agree.')).toBeVisible();
});

test('a file is checked, replayed, exported and deleted without being uploaded', async ({ page }) => {
  const sent: string[] = [];
  page.on('request', (request) => request.method() !== 'GET' && sent.push(request.url()));
  await open(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/You can trust \d/);
  await expect(page.getByText('106 never arrived')).toBeVisible();

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export the sound parts' }).click()]);
  const sound = readFileSync(await download.path(), 'utf8');
  expect(sound).toContain('105,5000,fill,bid,100.00,20');
  expect(sound).not.toContain('107,7000');

  await page.getByRole('link', { name: 'Replay it' }).click();
  await expect(page.getByText('You can trust this book.')).toBeVisible();
  await page.getByLabel('Go to number').fill('106');
  await page.getByRole('button', { name: 'Go', exact: true }).click();
  await expect(page.getByText('106 never arrived. This is the message that showed it.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'If you carry on anyway' })).toBeVisible();
  await expect(page.getByText('As it stood after 105.')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'If you carry on anyway' })).toBeVisible();
  await page.getByRole('link', { name: 'example', exact: true }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete it' }).click();
  await expect(page.getByRole('heading', { name: 'Recordings' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'example', exact: true })).toHaveCount(0);
  expect(sent).toEqual([]);
});

test('files that cannot be checked say why', async ({ page }) => {
  await open(page, 'notes.txt', Buffer.from('hello\nthere\n'));
  await expect(page.getByRole('alert')).toContainText('No order book messages were found');
  await page.getByTestId('file').setInputFiles({ name: 'cut.gz', mimeType: 'application/gzip', buffer: readFileSync(new URL('../web/public/sample.jsonl.gz', import.meta.url)).subarray(0, 5000) });
  await expect(page.getByRole('alert')).toContainText('damaged or incomplete');
  await page.getByTestId('file').setInputFiles({ name: 'empty.csv', mimeType: 'text/csv', buffer: Buffer.alloc(0) });
  await expect(page.getByRole('alert')).toContainText('No order book messages');
});

test('a saved recording can be shared, and nobody else can open it', async ({ page, browser }) => {
  await open(page);
  await page.getByRole('button', { name: 'Save or share' }).click();
  await page.getByRole('button', { name: 'Save online' }).click();
  await page.getByRole('button', { name: 'Make a link' }).click();
  const link = await page.getByLabel('Link to the report').inputValue();
  const id = await page.locator('dialog .quiet .mono').innerText();

  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto(link);
  await expect(stranger.getByText('106 never arrived')).toBeVisible();
  await expect(stranger.locator('body')).not.toContainText('100.0');
  await stranger.goto(`/recordings/${id}`);
  await expect(stranger.getByRole('heading', { name: 'Nothing here' })).toBeVisible();

  await page.getByRole('button', { name: 'Turn the link off' }).click();
  await expect(page.getByRole('button', { name: 'Make a link' })).toBeVisible();
  await stranger.goto(link);
  await expect(stranger.getByRole('heading', { name: 'Nothing here' })).toBeVisible();

  // The copy on the server opens in the site too.
  await page.goto(`/recordings/${id}/replay?at=5`);
  await expect(page.getByRole('heading', { name: 'If you carry on anyway' })).toBeVisible();
  await page.goto('/recordings');
  await expect(page.getByRole('link', { name: 'example', exact: true })).toHaveCount(1);
});

test('a key opens saved recordings until it is deleted', async ({ page, playwright, baseURL }) => {
  await open(page);
  await page.getByRole('button', { name: 'Save or share' }).click();
  await page.getByRole('button', { name: 'Save online' }).click();
  await expect(page.getByRole('button', { name: 'Make a link' })).toBeVisible();
  await page.goto('/api');
  await page.getByLabel('Name').fill('Laptop');
  await page.getByRole('button', { name: 'Create a key' }).click();
  const key = await page.getByLabel('New API key').inputValue();
  const outside = await playwright.request.newContext({ baseURL: baseURL!, extraHTTPHeaders: { authorization: `Bearer ${key}` } });
  const listed = await outside.get('/v1/recordings');
  expect(listed.status()).toBe(200);
  expect(JSON.stringify(await listed.json())).toContain('"example"');
  await page.getByRole('button', { name: 'Delete Laptop' }).click();
  await expect(page.getByRole('button', { name: 'Delete Laptop' })).toHaveCount(0);
  expect((await outside.get('/v1/recordings')).status()).toBe(401);
});

test('the example on the API page gives the answer it shows', async ({ page, request }) => {
  await page.goto('/api');
  await expect(page.getByText('"trusted_through": 105')).toBeVisible();
  const report = await (await request.post('/v1/check', { data: await (await request.get('/example.csv')).body() })).json();
  expect(report).toMatchObject({ received: 6, missing: 1, trusted_through: 105, gaps: [{ first: 106, last: 106, found_at: 107, repaired_by: null }] });
});

test('a live recording catches a lost message and a dropped connection', async ({ page }) => {
  const seen = await coinbase(page);
  await page.goto('/record');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await expect(page.getByTestId('state')).toHaveText('Trusted');
  await page.waitForTimeout(3200);
  await page.getByRole('button', { name: 'Lose one message' }).click();
  await expect(page.getByText('The last gap was repaired by a new snapshot')).toBeVisible({ timeout: 10_000 });
  expect(seen.snapshots).toBe(2);
  // The market is drawn while it is being recorded.
  await expect(page.locator('.live-map canvas')).toBeVisible();
  await expect(page.locator('.live-map .doubt')).not.toHaveCount(0);
  await page.getByRole('button', { name: 'Drop the connection' }).click();
  await expect.poll(() => seen.connections).toBe(2);
  await expect(page.getByTestId('state')).toHaveText('Trusted', { timeout: 10_000 });

  // Leaving by accident asks first.
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('link', { name: 'Recordings' }).click();
  await expect(page.getByRole('button', { name: 'Stop and check' })).toBeVisible();

  await page.getByRole('button', { name: 'Stop and check' }).click();
  await expect(page.getByRole('heading', { name: 'The 2 gaps' })).toBeVisible();
  await expect(page.getByText('The connection dropped and began again')).toBeVisible();
  await expect(page.getByText('2 faults in this recording were made on purpose')).toBeVisible();
});

test('a Binance recording joins its snapshot to its stream', async ({ page }) => {
  await binance(page);
  await page.goto('/record');
  await page.getByLabel('Exchange').selectOption('binance');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await expect(page.getByTestId('state')).toHaveText('Trusted', { timeout: 10_000 });
  await page.getByRole('button', { name: 'Stop and check' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Nothing is missing|You can trust/);
});

test('the market map leads to the moment that was picked', async ({ page }) => {
  await page.goto('/recordings/sample');
  await expect(page.getByText('1 of 21 levels')).toBeVisible();
  const map = page.locator('.bar.map canvas');
  await expect(map).toBeVisible();
  const box = (await map.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.35, box.y + box.height / 2);
  await expect(page).toHaveURL(/replay\?at=\d{4}$/);
  await expect(page.getByText('You can trust this book.')).toBeVisible();
});

test('the first page explains each gap in a whole market, and leads to it', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.wide canvas')).toBeVisible();
  await expect(page.locator('.notes li')).toHaveCount(3);
  await page.getByRole('link', { name: '41 messages lost at 04:35' }).click();
  await expect(page).toHaveURL(/sample\/replay\?at=\d+$/);
  await expect(page.getByText('41 messages never arrived.')).toBeVisible();

  // Pointing at the market reads it.
  if (test.info().project.name === 'laptop') {
    await page.goto('/');
    await page.locator('.wide .bar').hover({ position: { x: 300, y: 150 } });
    await expect(page.locator('.readout')).toContainText(/Offer41\d\.\d+/);
  }

  // A file can be opened from here too.
  await page.goto('/');
  await page.getByTestId('file').setInputFiles({ name: 'example.csv', mimeType: 'text/csv', buffer: EXAMPLE });
  await expect(page.getByText('106 never arrived')).toBeVisible();
});

test('every sample shows its market and says that it is generated', async ({ page }) => {
  await page.goto('/recordings');
  await expect(page.locator('.samples canvas')).toHaveCount(5);
  await expect(page.locator('.samples')).toContainText('Complete, 2,888 messages in Coinbase format');
  await page.getByRole('link', { name: 'Losses only a checksum shows' }).click();
  await expect(page.getByText('Generated sample in Kraken format')).toBeVisible();
  await expect(page.getByText('The exchange’s checksum did not match the book')).toHaveCount(2);
});

test('a link to part of a page goes to that part', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'How it was measured' }).click();
  await expect(page.getByRole('heading', { name: 'How it was measured' })).toBeInViewport();
});

test('every page works from the keyboard and at its own address', async ({ page }) => {
  for (const [path, heading] of [['/recordings', 'Recordings'], ['/recordings/sample', 'You can trust 95.2%'], ['/recordings/sample/replay?at=1045', 'DEMO-USD'], ['/record', 'Record a market'], ['/api', 'Check a feed'], ['/recordings/sample-fall', 'You can trust 89.4%'], ['/recordings/sample-drop', 'You can trust 89.5%'], ['/recordings/sample-checksum', 'You can trust 93.2%'], ['/recordings/sample-whole', 'Nothing is missing'], ['/recordings/sample-none', 'Nothing here'], ['/data', 'What happens to your data'], ['/limits', 'What it can and cannot see'], ['/no/such/page', 'This page never arrived']] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(heading);
  }
  await page.goto('/recordings/sample/replay');
  await page.getByRole('slider').focus();
  await page.keyboard.press('End');
  await expect(page).toHaveURL(/at=5800$/);
});
