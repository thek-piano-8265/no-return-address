// BNB Chain calls. This file has no network code of its own: it is handed one `post(url, body, label)`
// function, so there is exactly one place where a request can choose its road.
import { encodeFunctionData, decodeFunctionResult, decodeEventLog, parseAbi, keccak256 } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { CHAIN_ID, REGISTRY, RPC_URL, SECOND_RPC_URLS, SPONSOR_URL, AGENT_URI, sealKey } from './config.js';

export const abi = parseAbi([
  'struct MetadataEntry { string metadataKey; bytes metadataValue; }',
  'function register(string agentURI, MetadataEntry[] metadata) returns (uint256 agentId)',
  'function setMetadata(uint256 agentId, string metadataKey, bytes metadataValue)',
  'function getMetadata(uint256 agentId, string metadataKey) view returns (bytes)',
  'function ownerOf(uint256 tokenId) view returns (address)',
  'event Registered(uint256 indexed agentId, string agentURI, address indexed owner)',
  'event MetadataSet(uint256 indexed agentId, string indexed indexedMetadataKey, string metadataKey, bytes metadataValue)',
]);

const hex = (n) => '0x' + BigInt(n).toString(16);

export function makeChain(post, { wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let id = 0;
  async function rpc(url, method, params, label, how) {
    const res = await post(url, { jsonrpc: '2.0', id: ++id, method, params }, label ?? method, how);
    if (res?.error) throw Object.assign(new Error(res.error.message || 'RPC error'), { rpc: res.error });
    if (!res || !('result' in res)) throw new Error(`${method}: empty answer`);
    return res.result;
  }
  const read = (functionName, args, label) =>
    rpc(RPC_URL, 'eth_call', [{ to: REGISTRY, data: encodeFunctionData({ abi, functionName, args }) }, 'latest'], label)
      .then((data) => decodeFunctionResult({ abi, functionName, data }));

  async function sponsoredWrite(privateKey, data, onStep = () => {}) {
    const account = privateKeyToAccount(privateKey);
    onStep('sponsor');
    const tx = { from: account.address, to: REGISTRY, value: '0x0', data };
    const est = BigInt(await rpc(RPC_URL, 'eth_estimateGas', [tx], 'estimate gas'));
    const gas = (est * 12n) / 10n;
    const offer = await rpc(SPONSOR_URL, 'pm_isSponsorable', [{ ...tx, gas: hex(gas) }], 'ask gas sponsor');
    if (!offer?.sponsorable) throw new Error('The gas sponsor declined this letter. Nothing was sent.');
    const nonce = Number(BigInt(await rpc(SPONSOR_URL, 'eth_getTransactionCount', [account.address, 'pending'], 'read nonce')));
    const raw = await account.signTransaction({ chainId: CHAIN_ID, type: 'legacy', to: REGISTRY, value: 0n, data, gas, gasPrice: 0n, nonce });
    onStep('send');
    const hash = keccak256(raw);
    try {
      await rpc(SPONSOR_URL, 'eth_sendRawTransaction', [raw], 'hand over letter');
    } catch (e) {
      // A retry after a lost answer is told "already known": the first copy arrived.
      if (!/already known|nonce too low|known transaction/i.test(e.message)) throw e;
    }
    onStep('postmark');
    for (let i = 0; i < 40; i++) {
      const receipt = await rpc(RPC_URL, 'eth_getTransactionReceipt', [hash], 'read receipt');
      if (receipt) {
        if (receipt.status !== '0x1') throw new Error('The chain refused the letter.');
        const block = await rpc(RPC_URL, 'eth_getBlockByNumber', [receipt.blockNumber, false], 'read block time');
        return { hash, receipt, time: Number(BigInt(block.timestamp)), address: account.address };
      }
      await wait(i < 8 ? 1500 : 2500); // only some validators carry sponsored transactions, so a block can take a while
    }
    throw Object.assign(new Error('The letter was handed over but no block has carried it yet.'), { hash });
  }

  return {
    rpc, read,
    async sendFirst(privateKey, seal, onStep) {
      const data = encodeFunctionData({ abi, functionName: 'register', args: [AGENT_URI, [{ metadataKey: sealKey(0), metadataValue: seal }]] });
      const out = await sponsoredWrite(privateKey, data, onStep);
      for (const log of out.receipt.logs) {
        if (log.address.toLowerCase() !== REGISTRY.toLowerCase()) continue;
        try {
          const e = decodeEventLog({ abi, data: log.data, topics: log.topics });
          if (e.eventName === 'Registered') return { ...out, agentId: e.args.agentId.toString(), index: 0 };
        } catch { /* some other registry event */ }
      }
      throw new Error('No sender number in the receipt.');
    },
    async sendNext(privateKey, agentId, index, seal, onStep) {
      const data = encodeFunctionData({ abi, functionName: 'setMetadata', args: [BigInt(agentId), sealKey(index), seal] });
      return { ...(await sponsoredWrite(privateKey, data, onStep)), agentId: String(agentId), index };
    },
    // The date comes from the receipt of the original transaction, never from the current metadata value,
    // because the sender could overwrite the current value later.
    async postmarkOf({ tx, agentId, index, seal, registry, chainId }) {
      if (chainId !== CHAIN_ID || registry.toLowerCase() !== REGISTRY.toLowerCase()) throw new Error('This slip points at a registry this app does not know.');
      const receipt = await rpc(RPC_URL, 'eth_getTransactionReceipt', [tx], 'read receipt');
      if (!receipt || receipt.status !== '0x1') return { found: false };
      const carried = receipt.logs.some((log) => {
        if (log.address.toLowerCase() !== REGISTRY.toLowerCase()) return false;
        try {
          const e = decodeEventLog({ abi, data: log.data, topics: log.topics });
          return e.eventName === 'MetadataSet' && e.args.agentId === BigInt(agentId) &&
            e.args.metadataKey === sealKey(index) && e.args.metadataValue.toLowerCase() === seal;
        } catch { return false; }
      });
      if (!carried) return { found: false };
      const at = [receipt.blockNumber, false];
      const [block, second] = await Promise.all([
        rpc(RPC_URL, 'eth_getBlockByNumber', at, 'read block time'),
        Promise.any(SECOND_RPC_URLS.map(async (url) => {
          const b = await rpc(url, 'eth_getBlockByNumber', at, 'ask a second node', { spare: true });
          if (!b?.hash) throw new Error('no such block here');
          return b;
        })).catch(() => null),
      ]);
      if (block.hash !== receipt.blockHash) return { found: false };
      if (second && second.hash !== block.hash) throw new Error('Two nodes disagree about this block. Do not rely on this date yet.');
      return { found: true, time: Number(BigInt(block.timestamp)), block: Number(BigInt(block.number)), nodes: second ? 2 : 1 };
    },
    readSeal: (agentId, index) => read('getMetadata', [BigInt(agentId), sealKey(index)], 'read seal'),
  };
}
