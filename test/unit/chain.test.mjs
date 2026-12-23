import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeAbiParameters, encodeEventTopics, parseTransaction, recoverTransactionAddress, decodeFunctionData } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { makeChain, abi } from '../../src/core/chain.js';
import { REGISTRY, CHAIN_ID, RPC_URL, SPONSOR_URL, AGENT_URI, sealKey, SECOND_RPC_URLS } from '../../src/core/config.js';

const seal = '0x' + 'cd'.repeat(32);
const HASH = '0x' + 'aa'.repeat(32);
const metaLog = (agentId, value = seal, address = REGISTRY, index = 0) => ({
  address, topics: encodeEventTopics({ abi, eventName: 'MetadataSet', args: { agentId, indexedMetadataKey: sealKey(index) } }),
  data: encodeAbiParameters([{ type: 'string' }, { type: 'bytes' }], [sealKey(index), value]),
});
const regLog = (agentId, owner) => ({
  address: REGISTRY, topics: encodeEventTopics({ abi, eventName: 'Registered', args: { agentId, owner } }),
  data: encodeAbiParameters([{ type: 'string' }], [AGENT_URI]),
});

function fakeNet(over = {}) {
  const calls = [];
  const post = async (url, { method, params }) => {
    calls.push({ url, method, params });
    const base = {
      eth_estimateGas: () => '0x50000', pm_isSponsorable: () => ({ sponsorable: true }), eth_getTransactionCount: () => '0x0', eth_sendRawTransaction: () => HASH,
      eth_getTransactionReceipt: () => ({ status: '0x1', blockNumber: '0x10', blockHash: HASH, logs: [regLog(9n, REGISTRY), metaLog(9n)] }),
      eth_getBlockByNumber: () => ({ number: '0x10', hash: HASH, timestamp: '0x65000000' }),
    };
    const r = (over[method] ?? base[method])(params, url);
    return r?.error ? r : { result: r };
  };
  return { calls, chain: makeChain(post, { wait: async () => {} }) };
}
const slip = { tx: HASH, agentId: '9', index: 0, seal, registry: REGISTRY, chainId: CHAIN_ID };

test('the letter is a zero-gas-price transaction for the registry, signed by the new key, with only the seal in it', async () => {
  const { chain, calls } = fakeNet();
  const key = generatePrivateKey();
  const out = await chain.sendFirst(key, seal);
  assert.equal(out.agentId, '9');
  const raw = calls.find((c) => c.method === 'eth_sendRawTransaction');
  assert.equal(raw.url, SPONSOR_URL);
  const tx = parseTransaction(raw.params[0]);
  assert.equal(tx.gasPrice ?? 0n, 0n);
  assert.equal(tx.chainId, CHAIN_ID);
  assert.equal(tx.to.toLowerCase(), REGISTRY.toLowerCase());
  assert.equal(await recoverTransactionAddress({ serializedTransaction: raw.params[0] }), privateKeyToAccount(key).address);
  const { args } = decodeFunctionData({ abi, data: tx.data });
  assert.equal(args[0], AGENT_URI);
  assert.deepEqual(args[1], [{ metadataKey: sealKey(0), metadataValue: seal }]);
});
test('every first letter has the same length on the chain', async () => {
  const sizes = new Set();
  for (const s of ['00', '7f', 'ff']) {
    const { chain, calls } = fakeNet();
    await chain.sendFirst(generatePrivateKey(), '0x' + s.repeat(32));
    sizes.add(parseTransaction(calls.find((c) => c.method === 'eth_sendRawTransaction').params[0]).data.length);
  }
  assert.equal(sizes.size, 1);
});
test('the key never appears in any request', async () => {
  const { chain, calls } = fakeNet();
  const key = generatePrivateKey();
  await chain.sendFirst(key, seal);
  assert.ok(!JSON.stringify(calls).includes(key.slice(2)));
});
test('if the sponsor declines, nothing is signed or sent', async () => {
  const { chain, calls } = fakeNet({ pm_isSponsorable: () => ({ sponsorable: false }) });
  await assert.rejects(chain.sendFirst(generatePrivateKey(), seal), /declined/);
  assert.ok(!calls.some((c) => c.method === 'eth_sendRawTransaction'));
});
test('a resent letter that already arrived counts as arrived', async () => {
  const { chain } = fakeNet({ eth_sendRawTransaction: () => ({ error: { message: 'already known' } }) });
  assert.equal((await chain.sendFirst(generatePrivateKey(), seal)).agentId, '9');
});
test('checking: right seal, right sender, two nodes', async () => {
  const p = await fakeNet().chain.postmarkOf(slip);
  assert.deepEqual(p, { found: true, time: 0x65000000, block: 16, nodes: 2 });
});
test('checking: another seal, another sender, another letter number, another contract or a failed transaction is not found', async () => {
  const withLogs = (logs, status = '0x1') => fakeNet({ eth_getTransactionReceipt: () => ({ status, blockNumber: '0x10', blockHash: HASH, logs }) }).chain.postmarkOf(slip);
  assert.equal((await withLogs([metaLog(9n, '0x' + '01'.repeat(32))])).found, false);
  assert.equal((await withLogs([metaLog(8n)])).found, false);
  assert.equal((await withLogs([metaLog(9n, seal, REGISTRY, 1)])).found, false);
  assert.equal((await withLogs([metaLog(9n, seal, '0x' + '22'.repeat(20))])).found, false);
  assert.equal((await withLogs([metaLog(9n)], '0x0')).found, false);
});
test('checking: a node that lies about the block is caught by the second node', async () => {
  const { chain } = fakeNet({ eth_getBlockByNumber: (_p, url) => ({ number: '0x10', hash: url === RPC_URL ? HASH : '0x' + 'bb'.repeat(32), timestamp: '0x65000000' }) });
  await assert.rejects(chain.postmarkOf(slip), /Two nodes disagree/);
});
test('checking: when one second node refuses, the other one answers', async () => {
  const block = { number: '0x10', hash: HASH, timestamp: '0x65000000' };
  const bad = (url) => ({ eth_getBlockByNumber: (_p, u) => (u === url ? { error: { message: 'too many requests' } } : block) });
  for (const url of SECOND_RPC_URLS) assert.equal((await fakeNet(bad(url)).chain.postmarkOf(slip)).nodes, 2);
  const none = fakeNet({ eth_getBlockByNumber: (_p, u) => (u === RPC_URL ? block : null) }).chain;
  assert.equal((await none.postmarkOf(slip)).nodes, 1);
});
test('checking: a slip for some other registry is refused', async () => {
  await assert.rejects(fakeNet().chain.postmarkOf({ ...slip, registry: '0x' + '33'.repeat(20) }), /does not know/);
});
