// "Try to go around the mixnet": six ways a page could reach the node directly. All six must fail.
import { RPC_URL } from '../core/config.js';

const within = (ms, work) => Promise.race([work, new Promise((_, no) => setTimeout(() => no(new Error('no answer')), ms))]);

export async function tryEveryExit(url = RPC_URL) {
  const violations = [];
  const hear = (e) => violations.push({ directive: e.effectiveDirective, blocked: e.blockedURI });
  document.addEventListener('securitypolicyviolation', hear);
  const host = new URL(url).host;
  const body = '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}';
  const exits = {
    fetch: () => fetch(url, { method: 'POST', body }).then(() => true),
    XMLHttpRequest: () => new Promise((yes, no) => { const x = new XMLHttpRequest(); x.open('POST', url); x.onload = () => yes(true); x.onerror = () => no(new Error('blocked')); x.send(body); }),
    sendBeacon: async () => {
      const before = violations.length;
      navigator.sendBeacon(url, body);
      await new Promise((r) => setTimeout(r, 300));
      if (violations.length > before) throw new Error('blocked');
      return true;
    },
    'remote image': () => new Promise((yes, no) => {
      const before = violations.length;
      const i = new Image();
      i.onload = () => yes(true);
      i.onerror = () => setTimeout(() => (violations.length > before ? no(new Error('blocked')) : yes(true)), 50);
      i.src = `https://${host}/p.png?${Math.random()}`;
    }),
    WebSocket: async () => { new WebSocket(`wss://${host}`); return true; },
    WebRTC: async () => { new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }); return true; },
  };
  const rows = [];
  for (const [name, attempt] of Object.entries(exits)) {
    const before = violations.length;
    let got = false;
    try { got = await within(4000, attempt()); } catch { got = false; }
    if (!got) await new Promise((r) => setTimeout(r, 60)); // the policy event lands just after the error
    const v = violations.slice(before)[0];
    rows.push({ name, reached: got, stoppedBy: got ? null : v ? `Stopped by the page policy, ${v.directive}` : 'Switched off on this page' });
  }
  document.removeEventListener('securitypolicyviolation', hear);
  return rows;
}
