// Two papers come out of a sealing.
//  - the opening slip: what a reader needs to check the file. No key inside. Safe to hand over once you decide to.
//  - the sender's stub: the slip plus the burner key, locked with a passphrase. It lets the same sender add a later letter.
import { toHex, fromHex } from './seal.js';

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();
export const PBKDF2_ROUNDS = 600_000;

export const makeSlip = ({ agentId, index, salt, seal, tx, chainId, registry }) => ({
  kind: 'nra-opening-slip', v: 1, chainId, registry, agentId: String(agentId), index, tx, salt, seal,
});

export function readSlip(text) {
  let s;
  try { s = JSON.parse(text); } catch { throw new Error('This is not an opening slip.'); }
  const ok = s && s.kind === 'nra-opening-slip' && s.v === 1 && /^\d+$/.test(s.agentId) &&
    Number.isInteger(s.index) && s.index >= 0 && s.index < 1000 &&
    /^0x[0-9a-f]{64}$/.test(s.salt) && /^0x[0-9a-f]{64}$/.test(s.seal) && /^0x[0-9a-f]{64}$/.test(s.tx) &&
    /^0x[0-9a-fA-F]{40}$/.test(s.registry) && Number.isInteger(s.chainId);
  if (!ok) throw new Error('This is not an opening slip.');
  return s;
}

async function keyFrom(passphrase, salt, rounds) {
  const base = await subtle.importKey('raw', enc.encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function lockStub({ privateKey, slips }, passphrase) {
  if (!passphrase || passphrase.length < 10) throw new Error('Use a passphrase of at least 10 characters.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFrom(passphrase, salt, PBKDF2_ROUNDS);
  const box = await subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify({ privateKey, slips })));
  return { kind: 'nra-sender-stub', v: 1, kdf: 'PBKDF2-SHA256', rounds: PBKDF2_ROUNDS, salt: toHex(salt), iv: toHex(iv), box: toHex(new Uint8Array(box)) };
}

export async function openStub(text, passphrase) {
  let s;
  try { s = JSON.parse(text); } catch { throw new Error("This is not a sender's stub."); }
  if (s?.kind !== 'nra-sender-stub' || s.v !== 1) throw new Error("This is not a sender's stub.");
  const key = await keyFrom(passphrase, fromHex(s.salt), s.rounds);
  try {
    const plain = await subtle.decrypt({ name: 'AES-GCM', iv: fromHex(s.iv) }, key, fromHex(s.box));
    return JSON.parse(dec.decode(plain));
  } catch { throw new Error('That passphrase does not open this stub.'); }
}
