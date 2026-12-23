import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch } from './helpers.mjs';

let site, browser;
before(async () => { site = await serve(); browser = await launch(); });
after(async () => { await browser?.close(); site?.close(); });

test('all six ways around the mixnet are shut', async () => {
  const page = await browser.newPage();
  await page.goto(site.url + '#road');
  await page.click('#escape');
  await page.waitForSelector('#exits h2', { timeout: 20_000 });
  assert.equal(await page.textContent('#exits h2'), 'All 6 exits are shut.');
  assert.equal(await page.locator('#exits .open').count(), 0);
  await page.close();
});

test('the exit check itself can fail: without the policy it reports open exits', async () => {
  const page = await browser.newPage();
  await page.route('**/*.html', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '') });
  });
  await page.route('https://bsc-testnet-rpc.publicnode.com/**', (r) => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
  await page.goto(site.url + 'index.html#road');
  await page.click('#escape');
  await page.waitForSelector('#exits h2', { timeout: 20_000 });
  assert.match(await page.textContent('#exits h2'), /exits are open\. Do not use this page/);
  await page.close();
});

test('no tunnel, no letter: nothing falls back to a direct request', async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const asked = [];
  context.on('request', (r) => asked.push(new URL(r.url()).hostname));
  await context.route('https://validator.nymtech.net/**', (r) => r.abort());
  await page.goto(site.url);
  await page.setInputFiles('#file', { name: 'memo.txt', mimeType: 'text/plain', buffer: Buffer.from('memo') });
  await page.click('#postBtn');
  await page.waitForSelector('#trouble:not([hidden])', { timeout: 60_000 });
  assert.match(await page.textContent('#trouble'), /nothing was sent/);
  assert.ok(!asked.some((h) => /publicnode|nodereal|drpc/.test(h)));
  assert.equal(await page.isEnabled('#postBtn'), true);
  await context.close();
});
