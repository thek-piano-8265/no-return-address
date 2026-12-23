import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sealBytes, sealMatches, newSalt, toHex, fromHex } from '../../src/core/seal.js';
import { makeSlip, readSlip, lockStub, openStub } from '../../src/core/slip.js';
import { REGISTRY, CHAIN_ID } from '../../src/core/config.js';

const bytes = (s) => new TextEncoder().encode(s);

test('a seal matches an independent SHA-256 of the written formula', async () => {
  const salt = new Uint8Array(32).fill(7);
  const inner = createHash('sha256').update('memo').digest();
  const want = createHash('sha256').update(Buffer.concat([Buffer.from('nra/1'), Buffer.from(salt), inner])).digest('hex');
  assert.equal(toHex(await sealBytes(bytes('memo'), salt)), '0x' + want);
});
test('the same file sealed twice gives two unrelated seals, so a guessed file cannot be looked up', async () => {
  assert.notEqual(toHex(await sealBytes(bytes('memo'), newSalt())), toHex(await sealBytes(bytes('memo'), newSalt())));
});
test('one changed byte, or another salt, breaks the match', async () => {
  const salt = newSalt();
  const seal = toHex(await sealBytes(bytes('Valve 7 failed.'), salt));
  assert.equal(await sealMatches(bytes('Valve 7 failed.'), toHex(salt), seal), true);
  assert.equal(await sealMatches(bytes('Valve 7 failed!'), toHex(salt), seal), false);
  assert.equal(await sealMatches(bytes('Valve 7 failed.'), toHex(newSalt()), seal), false);
});
test('bad salts and bad hex are refused', async () => {
  await assert.rejects(sealBytes(bytes('x'), new Uint8Array(31)));
  assert.throws(() => fromHex('0xzz'));
});

const slip = makeSlip({ agentId: 12n, index: 0, salt: '0x' + 'ab'.repeat(32), seal: '0x' + 'cd'.repeat(32), tx: '0x' + 'ef'.repeat(32), chainId: CHAIN_ID, registry: REGISTRY });
test('a slip survives a round trip and carries no key', () => {
  assert.deepEqual(readSlip(JSON.stringify(slip)), slip);
  assert.ok(!/key/i.test(Object.keys(slip).join()));
});
test('a damaged slip is refused before anything is asked of the network', () => {
  for (const bad of ['', '{}', JSON.stringify({ ...slip, seal: '0x12' }), JSON.stringify({ ...slip, agentId: '1; drop' }), JSON.stringify({ ...slip, index: -1 }), JSON.stringify({ ...slip, tx: undefined })])
    assert.throws(() => readSlip(bad), /not an opening slip/);
});
test('the stub opens with its passphrase only, and shows no key while locked', async () => {
  const sender = { privateKey: '0x' + '11'.repeat(32), slips: [slip] };
  const text = JSON.stringify(await lockStub(sender, 'correct horse battery'));
  assert.ok(!text.includes('11'.repeat(32)));
  assert.deepEqual(await openStub(text, 'correct horse battery'), sender);
  await assert.rejects(openStub(text, 'correct horse batterz'), /does not open/);
  await assert.rejects(lockStub(sender, 'short'), /at least 10/);
});
