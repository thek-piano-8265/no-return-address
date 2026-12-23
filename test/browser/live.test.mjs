// Posts a real letter on BNB Smart Chain testnet through the real mixnet. Needs a network; takes about a minute.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { serve, launch, watchNetwork } from './helpers.mjs';

let site, browser;
before(async () => { site = await serve(); browser = await launch(); });
after(async () => { await browser?.close(); site?.close(); });
const SHOTS = process.env.SHOTS;

test('post, keep the slip, check it, and catch a changed file', { timeout: 170_000 }, async () => {
  if (SHOTS) await mkdir(SHOTS, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const page = await context.newPage();
  const net = await watchNetwork(context, page);
  const shot = async (n, o) => SHOTS && page.screenshot({ path: `${SHOTS}/${n}.png`, ...o });
  await page.goto(site.url);
  await shot('1-empty', { fullPage: true });
  const file = { name: 'inspection-memo.txt', mimeType: 'text/plain', buffer: Buffer.from('Valve 7 failed inspection.') };
  await page.setInputFiles('#file', file);
  await page.waitForSelector('#sealed:not([hidden])');
  await shot('2-sealed');
  await page.click('#postBtn');
  await page.waitForTimeout(1500);
  await shot('3-posting');
  await page.waitForSelector('#receipt:not([hidden]), #trouble:not([hidden])', { timeout: 120_000 });
  assert.equal(await page.isVisible('#trouble'), false, await page.textContent('#trouble'));
  await page.waitForTimeout(500);
  await shot('4-posted', { fullPage: true });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#saveSlip')]);
  const slip = await readFile(await dl.path());
  await page.fill('#lockPass', 'correct horse battery');
  const [stub] = await Promise.all([page.waitForEvent('download'), page.click('#saveStub')]);
  assert.ok(!(await readFile(await stub.path(), 'utf8')).includes('privateKey'));

  await page.click('nav a[href="#check"]');
  await page.setInputFiles('#chkSlip', { name: 'slip.json', mimeType: 'application/json', buffer: slip });
  await page.setInputFiles('#chkFile', file);
  await page.click('#chkBtn');
  await page.waitForSelector('#verdict:not([hidden]), #chkTrouble:not([hidden])', { timeout: 100_000 });
  await shot('5-checked');
  assert.match(await page.textContent('#verdict h2'), /This exact file was sealed by/);
  await page.setInputFiles('#chkFile', { ...file, buffer: Buffer.from('Valve 7 passed inspection.') });
  await page.click('#chkBtn');
  await page.waitForSelector('#verdict.no');
  await shot('6-changed');
  // What the browser itself saw leaving: this site, the Nym directory, Nym gateways. No node, no sponsor.
  console.log('http hosts', [...net.hosts], 'sockets', net.sockets.size);
  const outside = [...net.hosts].filter((h) => h !== new URL(site.url).host && h !== 'validator.nymtech.net');
  assert.deepEqual(outside, []);

  await page.click('nav a[href="#road"]');
  await page.click('#escape');
  await page.waitForSelector('#exits h2');
  await shot('7-road', { fullPage: true });

  await context.close();
});
