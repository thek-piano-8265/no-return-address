// Every host the app is allowed to talk to, and the road each one must take.
export const CHAIN_ID = 97; // BNB Smart Chain testnet
export const REGISTRY = '0x8004A818BFB912233c491871b3d84c89A494BD9e'; // ERC-8004 identity registry, BSC testnet
export const RPC_URL = 'https://bsc-testnet-rpc.publicnode.com';
// Asked together when a letter is checked. One answer is enough; two are asked because public nodes sometimes refuse a mixnet exit.
export const SECOND_RPC_URLS = ['https://bsc-testnet.drpc.org', 'https://api.zan.top/bsc-testnet'];
export const SPONSOR_URL = 'https://bsc-megafuel-testnet.nodereal.io'; // MegaFuel, BSC testnet
export const EXPLORER = 'https://testnet.bscscan.com';

export const MIXNET_HOSTS = [RPC_URL, ...SECOND_RPC_URLS, SPONSOR_URL].map((u) => new URL(u).hostname);
export const NYM_API_HOST = 'validator.nymtech.net';

// Every sender writes the same agent file, byte for byte, so the file cannot tell senders apart.
export const AGENT_FILE = {
  type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1',
  name: 'Sealed letter',
  description: 'A pseudonymous sender. Each seal is a salted hash of one document, dated by the block that carries it.',
  image: '',
  services: [],
  active: true,
};
export const AGENT_URI = 'data:application/json;utf8,' + JSON.stringify(AGENT_FILE);
export const sealKey = (index) => `nra.seal.${index}`;
