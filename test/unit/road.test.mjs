import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { makeRoad } from '../../src/core/road.js';

const answer = (text, status = 200) => ({ status, text: async () => text });
const quick = { pause: async () => {} };

test('nothing is sent before the tunnel is up', async () => {
  let calls = 0;
  const road = makeRoad({ setup: async () => {}, fetch: async () => { calls++; return answer('{}'); } }, quick);
  await assert.rejects(road.send('https://a.example/', {}, 'x'), /No road is open/);
  assert.equal(calls, 0);
});
test('a tunnel that fails stays shut, and can be tried again', async () => {
  let n = 0;
  const road = makeRoad({ setup: async () => { if (++n === 1) throw new Error('no gateway'); }, fetch: async () => answer('{}') }, quick);
  await assert.rejects(road.open(), /no gateway/);
  assert.equal(road.isUp(), false);
  await road.open();
  assert.equal(road.isUp(), true);
});
test('two callers share one setup', async () => {
  let n = 0;
  const road = makeRoad({ setup: async () => { n++; }, fetch: async () => answer('{}') }, quick);
  await Promise.all([road.open(), road.open()]);
  assert.equal(n, 1);
});
test('a lost request is retried on the same road and then given up, never rerouted', async () => {
  const direct = globalThis.fetch;
  let around = 0;
  globalThis.fetch = async () => { around++; return answer('{}'); };
  let n = 0;
  const road = makeRoad({ setup: async () => {}, fetch: async () => { n++; throw new Error('lost'); } }, quick);
  await road.open();
  await assert.rejects(road.send('https://a.example/', {}, 'read'), /did not get through after 4 tries/);
  globalThis.fetch = direct;
  assert.equal(n, 4);
  assert.equal(around, 0);
  assert.equal(road.isUp(), false);
});
test('a spare request that fails leaves the road open', async () => {
  const road = makeRoad({ setup: async () => {}, fetch: async (u) => { if (u.includes('spare')) throw new Error('refused'); return answer('{"ok":1}'); } }, quick);
  await road.open();
  await assert.rejects(road.post('https://spare.example/', {}, 'extra', { spare: true }), /extra did not get through/);
  assert.equal(road.isUp(), true);
  assert.equal(road.journal[0].tries, 2);
  assert.deepEqual(await road.post('https://a.example/', {}, 'x'), { ok: 1 });
});
test('closing the road stops later requests', async () => {
  const road = makeRoad({ setup: async () => {}, fetch: async () => answer('{}') }, quick);
  await road.open(); await road.close();
  await assert.rejects(road.send('https://a.example/', {}, 'x'), /No road is open/);
});
test('no other file in the app opens a connection', async () => {
  const allowed = new Set(['escape.js', 'proof.js']); // the escape attempt and the separate address test
  for (const dir of ['src/core', 'src/web'])
    for (const f of (await readdir(dir)).filter((x) => x.endsWith('.js') && !allowed.has(x))) {
      const code = (await readFile(`${dir}/${f}`, 'utf8')).replace(/\/\/.*$/gm, '');
      assert.doesNotMatch(code, /(?<![\w.])fetch\(|new XMLHttpRequest|sendBeacon|new WebSocket|createPublicClient|\bhttp\(/, `${dir}/${f}`);
    }
});
