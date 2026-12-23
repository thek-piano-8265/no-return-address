// A seal is SHA-256( "nra/1" || salt || SHA-256(file) ).
// The file never leaves this module's caller: only the 32-byte seal is ever sent.
const enc = new TextEncoder();
const subtle = globalThis.crypto.subtle;

export const toHex = (bytes) => '0x' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
export function fromHex(hex) {
  const h = String(hex).replace(/^0x/, '');
  if (h.length % 2 || /[^0-9a-f]/i.test(h)) throw new Error('not a hex string');
  return Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
}

const sha256 = async (bytes) => new Uint8Array(await subtle.digest('SHA-256', bytes));

export const newSalt = () => globalThis.crypto.getRandomValues(new Uint8Array(32));

export async function sealBytes(fileBytes, salt) {
  if (!(salt instanceof Uint8Array) || salt.length !== 32) throw new Error('salt must be 32 bytes');
  const inner = await sha256(fileBytes);
  const domain = enc.encode('nra/1');
  const buf = new Uint8Array(domain.length + 64);
  buf.set(domain, 0);
  buf.set(salt, domain.length);
  buf.set(inner, domain.length + 32);
  return sha256(buf);
}

export const sealMatches = async (fileBytes, saltHex, sealHex) =>
  toHex(await sealBytes(fileBytes, fromHex(saltHex))) === String(sealHex).toLowerCase();
