import { describe, expect, it } from 'vitest';
import { pack } from '../shared/bytes.ts';
import { LIMITS } from '../shared/limits.ts';
import { tidy } from '../server/service.ts';
import { example, ORIGIN, Site } from './helpers.ts';
import { answer } from '../server/app.ts';

const lost = example(106);

describe('checking', () => {
  it('finds the missing message without a key and saves nothing', async () => {
    const site = new Site();
    const report = await site.visitor().json('POST', '/v1/check', lost);
    expect(report).toMatchObject({ received: 6, missing: 1, trusted_through: 105, gap_count: 1, ends: 'in_doubt' });
    expect(report.gaps[0]).toMatchObject({ cause: 'missing', first: 106, last: 106, found_at: 107, repaired_by: null });
    expect(report.gaps[0].levels_wrong).toBeUndefined();
    expect(await site.services.db.all('SELECT id FROM recordings')).toEqual([]);
    expect(await site.services.db.all('SELECT id FROM workspaces')).toEqual([]);
  });

  it('reads gzip and gives the same answer', async () => {
    const visitor = new Site().visitor();
    expect(await visitor.json('POST', '/v1/check', await pack(lost))).toEqual(await visitor.json('POST', '/v1/check', lost));
  });

  it.each([
    ['', 400, 'empty'],
    ['hello\nworld', 422, 'no_messages'],
    [new Uint8Array([0x1f, 0x8b, 1, 2, 3]), 400, 'unreadable'],
    [new Uint8Array(LIMITS.packedBytes + 1), 413, 'too_large'],
  ])('refuses a bad file (%#)', async (body, status, code) => {
    const response = await new Site().visitor().send('POST', '/v1/check', body);
    expect(response.status).toBe(status);
    expect((await response.json()).error.code).toBe(code);
  });

  it('stops a small file that unpacks into a huge one', async () => {
    const bomb = await pack(new Uint8Array(60_000_000));
    expect(bomb.length).toBeLessThan(LIMITS.packedBytes);
    expect((await new Site().visitor().send('POST', '/v1/check', bomb)).status).toBe(413);
  });

  it('stops a file of tiny messages before it fills the memory', async () => {
    let rows = 'seq,action,side,price,size\n1,empty,,,\n';
    for (let i = 2; i < 700_000; ++i) rows += `${i},add,bid,1,1\n`;
    expect(rows.length).toBeLessThan(LIMITS.plainBytes);
    const response = await new Site().visitor().send('POST', '/v1/check', await pack(rows));
    expect(response.status).toBe(413);
  });

  it.each(['', '\n'])('stops one enormous line, however it ends (%j)', async (end) => {
    const levels = Array.from({ length: 350_000 }, (_, i) => `["${i + 1}","1"]`).join();
    const line = `{"lastUpdateId":1,"bids":[${levels}],"asks":[]}${end}`;
    const site = new Site();
    const response = await site.visitor().send('POST', '/v1/check', await pack(line));
    expect(response.status).toBe(413);
    expect((await response.json()).error.code).toBe('too_large');
    // The next visitor is served as if nothing had happened.
    expect((await site.visitor().json('POST', '/v1/check', lost)).missing).toBe(1);
  });

  it('refuses an oversized upload that does not say its size', async () => {
    let sent = 0;
    const endless = new ReadableStream({ pull(controller) { sent += 100_000; controller.enqueue(new Uint8Array(100_000)); } });
    const request = new Request(`${ORIGIN}/v1/check`, { method: 'POST', body: endless, duplex: 'half' } as RequestInit);
    const response = await answer(new Site().services, request, { address: 'a' });
    expect(response?.status).toBe(413);
    expect(sent).toBeLessThan(LIMITS.packedBytes + 1_000_000);
  });
});

describe('recordings', () => {
  it('saves, reads, rebuilds, exports and deletes', async () => {
    const visitor = new Site().visitor();
    const response = await visitor.send('POST', '/v1/recordings?name=Morning', await pack(lost));
    expect(response.status).toBe(201);
    expect(response.headers.get('set-cookie')).toMatch(/HttpOnly; SameSite=Strict; .*Secure/);
    const saved = await response.json();
    expect(saved).toMatchObject({ name: 'Morning', gap_count: 1, shared: false, share_token: null });

    const { recordings } = await visitor.json('GET', '/v1/recordings');
    expect(recordings).toHaveLength(1);
    expect(recordings[0]).not.toHaveProperty('report');
    expect((await visitor.json('GET', `/v1/recordings/${saved.id}`)).report).toEqual(saved.report);
    expect((await visitor.json('GET', `/v1/recordings/${saved.id}/gaps`)).gaps).toEqual(saved.report.gaps);

    const before = await visitor.json('GET', `/v1/recordings/${saved.id}/book?seq=105`);
    expect(before).toMatchObject({ trusted: true, book: { spread: '0.03' }, last_trusted_book: null });
    const after = await visitor.json('GET', `/v1/recordings/${saved.id}/book?seq=107`);
    expect(after).toMatchObject({ trusted: false, trusted_through: 105, book: { spread: '0.02' }, last_trusted_book: { spread: '0.03' } });
    const missing = await visitor.send('GET', `/v1/recordings/${saved.id}/book?seq=106`);
    expect(missing.status).toBe(404);
    expect((await missing.json()).error.message).toContain('never arrived');
    expect((await visitor.send('GET', `/v1/recordings/${saved.id}/book?index=99`)).status).toBe(404);
    for (const bad of ['', '?seq=x', '?seq=-1', '?seq=1&index=1', '?seq=105&depth=101'])
      expect((await visitor.send('GET', `/v1/recordings/${saved.id}/book${bad}`)).status).toBe(400);

    const sound = await (await visitor.send('GET', `/v1/recordings/${saved.id}/sound`)).text();
    expect(sound).toContain('105,');
    expect(sound).not.toContain('107,');
    const file = new Uint8Array(await (await visitor.send('GET', `/v1/recordings/${saved.id}/capture`)).arrayBuffer());
    expect(file).toEqual(await pack(lost));

    expect((await visitor.send('DELETE', `/v1/recordings/${saved.id}`)).status).toBe(204);
    expect((await visitor.send('GET', `/v1/recordings/${saved.id}`)).status).toBe(404);
    expect(await visitor.site.services.db.all('SELECT * FROM captures')).toEqual([]);
  });

  it('makes no workspace for a file it cannot read', async () => {
    const visitor = new Site().visitor();
    expect((await visitor.send('POST', '/v1/recordings', 'nonsense')).status).toBe(422);
    expect(await visitor.site.services.db.all('SELECT * FROM workspaces')).toEqual([]);
  });

  it('hides one visitor’s recordings from every other', async () => {
    const site = new Site();
    const owner = site.visitor();
    const other = site.visitor('198.51.100.2');
    const { id } = await owner.json('POST', '/v1/recordings', lost);
    await other.json('POST', '/v1/recordings', lost);
    for (const visitor of [other, site.visitor('198.51.100.3')]) {
      for (const [method, path] of [['GET', ''], ['GET', '/gaps'], ['GET', '/book?seq=105'], ['GET', '/sound'], ['GET', '/capture'], ['POST', '/share'], ['DELETE', '/share'], ['DELETE', '']] as const)
        expect((await visitor.send(method, `/v1/recordings/${id}${path}`)).status, `${method} ${path}`).toBe(404);
    }
    expect((await owner.json('GET', '/v1/recordings')).recordings).toHaveLength(1);
  });

  it('refuses a change that another website started', async () => {
    const visitor = new Site().visitor();
    const { id } = await visitor.json('POST', '/v1/recordings', lost);
    expect((await visitor.send('DELETE', `/v1/recordings/${id}`, undefined, { origin: 'https://evil.test' })).status).toBe(403);
    expect((await visitor.send('GET', `/v1/recordings/${id}`)).status).toBe(200);
  });

  it('shares a report with no prices in it, and turns the link off', async () => {
    const site = new Site();
    const owner = site.visitor();
    const { id } = await owner.json('POST', '/v1/recordings', lost);
    const { token, url } = await owner.json('POST', `/v1/recordings/${id}/share`);
    expect(url).toBe(`${ORIGIN}/s/${token}`);
    expect((await owner.json('POST', `/v1/recordings/${id}/share`)).token).toBe(token);
    const reader = site.visitor('198.51.100.9');
    const text = await (await reader.send('GET', `/v1/shared/${token}`)).text();
    expect(JSON.parse(text).report.gap_count).toBe(1);
    expect(text).not.toMatch(/price|100\.0|99\.98/);
    expect(text).not.toContain(id);

    site.now += 100 * 86_400_000;
    expect((await reader.send('GET', `/v1/shared/${token}`)).status).toBe(200);
    expect((await owner.send('DELETE', `/v1/recordings/${id}/share`)).status).toBe(204);
    expect((await reader.send('GET', `/v1/shared/${token}`)).status).toBe(404);
  });

  it('forgets recordings after 30 days', async () => {
    const site = new Site();
    const visitor = site.visitor();
    const { id } = await visitor.json('POST', '/v1/recordings', lost);
    site.now += LIMITS.keepMs + 1;
    expect((await visitor.send('GET', `/v1/recordings/${id}`)).status).toBe(404);
    await tidy(site.services);
    for (const table of ['recordings', 'captures', 'workspaces'])
      expect(await site.services.db.all(`SELECT * FROM ${table}`), table).toEqual([]);
    // The old cookie simply starts a new workspace.
    expect((await visitor.send('POST', '/v1/recordings', lost)).status).toBe(201);
  });
});

describe('keys', () => {
  it('opens the same workspace, keeps only a hash, and can be deleted', async () => {
    const site = new Site();
    const browser = site.visitor();
    const { id } = await browser.json('POST', '/v1/recordings', lost);
    const made = await browser.json('POST', '/v1/keys?name=Laptop');
    expect(made.key).toMatch(/^s106_[0-9a-f]{48}$/);
    expect(JSON.stringify(await site.services.db.all('SELECT * FROM api_keys'))).not.toContain(made.key);
    expect(JSON.stringify(await browser.json('GET', '/v1/keys'))).not.toContain(made.key);

    const script = site.visitor('198.51.100.4');
    script.key = made.key;
    expect((await script.json('GET', '/v1/recordings')).recordings[0].id).toBe(id);
    expect((await script.send('POST', '/v1/keys')).status).toBe(403);
    expect((await browser.send('DELETE', `/v1/keys/${made.id}`)).status).toBe(204);
    expect((await script.send('GET', '/v1/recordings')).status).toBe(401);
  });

  it('allows five', async () => {
    const visitor = new Site().visitor();
    for (let i = 0; i < LIMITS.keysEach; ++i) expect((await visitor.send('POST', '/v1/keys')).status).toBe(201);
    expect((await visitor.send('POST', '/v1/keys')).status).toBe(409);
  });
});

describe('limits', () => {
  it('counts one visitor and leaves the others alone', async () => {
    const site = new Site();
    const greedy = site.visitor();
    const statuses = [];
    const noon = site.now;
    for (let i = 0; i <= LIMITS.rates.check.each; ++i) {
      if (i % 90 === 0) site.now += 60_000; // Slow enough for the limit on each minute.
      statuses.push((await greedy.send('POST', '/v1/check', lost)).status);
    }
    site.now = noon;
    expect(statuses.slice(0, -1).every((status) => status === 200)).toBe(true);
    const refused = await greedy.send('POST', '/v1/check', lost);
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('retry-after'))).toBe(12 * 3600);
    expect((await site.visitor('198.51.100.2').send('POST', '/v1/check', lost)).status).toBe(200);
    site.now += 86_400_000;
    expect((await greedy.send('POST', '/v1/check', lost)).status).toBe(200);
  });

  it('treats one home’s IPv6 addresses as one visitor', async () => {
    const site = new Site();
    await site.visitor('2001:db8:1:2::1').send('POST', '/v1/check', lost);
    await site.visitor('2001:db8:1:2:ffff:1:2:3').send('POST', '/v1/check', lost);
    await site.visitor('2001:db8:1:3::1').send('POST', '/v1/check', lost);
    const counts = await site.services.db.all<{ count: number }>("SELECT count FROM counters WHERE name LIKE 'check%' AND name NOT LIKE '%everyone' ORDER BY count");
    expect(counts.map((row) => row.count)).toEqual([1, 2]);
  });

  it('tells IPv4 visitors apart when the server also listens on IPv6', async () => {
    const site = new Site();
    for (const address of ['::ffff:203.0.113.1', '203.0.113.1', '::FFFF:198.51.100.2'])
      await site.visitor(address).send('POST', '/v1/check', lost);
    const counts = await site.services.db.all<{ count: number }>("SELECT count FROM counters WHERE name LIKE 'check%' AND name NOT LIKE '%everyone' ORDER BY count");
    expect(counts.map((row) => row.count)).toEqual([1, 2]);
  });

  it('stops for the day when everyone together reaches the total, before reading the file', async () => {
    const site = new Site();
    await site.visitor().send('POST', '/v1/check', lost);
    await site.services.db.all("UPDATE counters SET count = ? WHERE name LIKE 'check%everyone'", LIMITS.rates.check.total);
    const refused = await site.visitor('198.51.100.2').send('POST', '/v1/check', 'nonsense');
    expect(refused.status).toBe(503);
  });

  it('counts requests with a wrong key', async () => {
    const site = new Site();
    const visitor = site.visitor();
    visitor.key = `s106_${'0'.repeat(48)}`;
    for (const path of ['/v1/recordings', '/v1/nowhere', '/mcp']) await visitor.send('GET', path);
    const [row] = await site.services.db.all("SELECT count FROM counters WHERE name LIKE 'request%everyone'");
    expect(row?.count).toBe(3);
  });

  it('holds 20 recordings, even when they are saved at the same moment', async () => {
    const site = new Site();
    const visitor = site.visitor();
    for (let i = 0; i < 18; ++i) await visitor.send('POST', '/v1/recordings', lost);
    site.now += 86_400_000;
    const statuses = await Promise.all(Array.from({ length: 5 }, async () => (await visitor.send('POST', '/v1/recordings', lost)).status));
    expect(statuses.sort()).toEqual([201, 201, 409, 409, 409]);
  });

  it('limits new workspaces', async () => {
    const site = new Site();
    const statuses = [];
    for (let i = 0; i < 6; ++i) statuses.push((await site.visitor().send('POST', '/v1/recordings', lost)).status);
    expect(statuses).toEqual([201, 201, 201, 201, 201, 429]);
  });
});

it('limits a burst on every address, health and wrong keys included', async () => {
  const site = new Site();
  const path = ['/v1/health', '/v1/openapi.json', '/v1/recordings', '/v1/nowhere'];
  const from = (address: string, i: number) =>
    answer(site.services, new Request(ORIGIN + path[i % path.length], { headers: { authorization: 'Bearer wrong' } }), { address });
  for (let i = 0; i < LIMITS.requestsEachMinute; ++i) expect((await from('198.51.100.9', i))!.status).not.toBe(429);
  for (let i = 0; i < path.length; ++i) expect((await from('198.51.100.9', i))!.status).toBe(429);
  expect((await from('198.51.100.10', 0))!.status).toBe(200);
  site.now += 60_000;
  expect((await from('198.51.100.9', 0))!.status).toBe(200);
});
