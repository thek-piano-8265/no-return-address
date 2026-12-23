// Loaded before anything else on the page.
// The tunnel lives in its own worker, so the page itself never needs a network primitive.
// The content security policy stops fetch, XHR, beacons and remote images. It cannot stop the two below:
//  - WebSocket: the policy has to allow wss: because Nym gateways sit on many hosts;
//  - WebRTC: no content security policy covers it, and a STUN request would show the real address.
// So the page gives both of them up.
export const refused = [];
const refuse = (name) => class {
  constructor(target) {
    refused.push({ name, target: String(target ?? '') });
    throw new DOMException(`${name} is switched off on this page.`, 'SecurityError');
  }
};
for (const name of ['WebSocket', 'WebTransport', 'EventSource', 'RTCPeerConnection', 'webkitRTCPeerConnection']) {
  if (name in window) Object.defineProperty(window, name, { value: refuse(name), writable: false, configurable: false });
}
