// Seals one file and sends the seal over the mixnet. Prints public values only.
//   npm run send -- ./letter.pdf            (writes letter.pdf.slip.json next to it)
import { readFile, writeFile } from 'node:fs/promises';
import { generatePrivateKey } from 'viem/accounts';
import { setupMixTunnel, mixFetch, disconnectMixTunnel } from '@nymproject/mix-fetch';
import { makeRoad } from '../src/core/road.js';
import { makeChain } from '../src/core/chain.js';
import { newSalt, sealBytes, toHex } from '../src/core/seal.js';
import { makeSlip } from '../src/core/slip.js';
import { CHAIN_ID, REGISTRY, EXPLORER } from '../src/core/config.js';

const file = process.argv[2];
if (!file) { console.error('usage: npm run send -- <file>'); process.exit(2); }
const road = makeRoad({ setup: () => setupMixTunnel(), fetch: mixFetch, disconnect: disconnectMixTunnel });
road.on((e) => {
  if (e.type === 'tunnel') console.log(`tunnel ${e.state}${e.ms ? ` in ${(e.ms / 1000).toFixed(1)} s` : ''}`);
  else if (e.row.ok) console.log(`  ${e.row.label.padEnd(18)} ${String(e.row.ms).padStart(6)} ms  try ${e.row.tries}`);
  else if (e.row.tries > 1) console.log(`  ${e.row.label.padEnd(18)} retry ${e.row.tries}`);
});
const awake = setInterval(() => {}, 1000); // request timers do not keep Node running by themselves
try {
  const bytes = new Uint8Array(await readFile(file));
  const salt = newSalt();
  const seal = toHex(await sealBytes(bytes, salt));
  await road.open();
  const chain = makeChain(road.post);
  const out = await chain.sendFirst(generatePrivateKey(), seal);
  const back = await chain.readSeal(out.agentId, 0);
  const slip = makeSlip({ agentId: out.agentId, index: 0, salt: toHex(salt), seal, tx: out.hash, chainId: CHAIN_ID, registry: REGISTRY });
  await writeFile(file + '.slip.json', JSON.stringify(slip, null, 2));
  console.log(JSON.stringify({ sender: out.agentId, seal, readBack: back === seal, gasPricePaid: Number(out.receipt.effectiveGasPrice), block: Number(out.receipt.blockNumber), postmark: new Date(out.time * 1000).toISOString(), tx: `${EXPLORER}/tx/${out.hash}` }, null, 2));
} catch (e) { console.error('FAILED', e.message, e.hash ?? ''); process.exitCode = 1; }
clearInterval(awake);
await road.close().catch(() => {});
process.exit();
