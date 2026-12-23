// The only road out. Every request the app makes goes through `send()`, and `send()` only knows the mixnet.
// There is no fallback branch: if the tunnel is down, a request fails.
export function makeRoad({ setup, fetch: mixFetch, disconnect }, { timeoutMs = 25_000, tries = 4, now = () => performance.now(), pause = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let opening = null;
  let up = false;
  const journal = [];
  const listeners = new Set();
  const tell = (event) => listeners.forEach((fn) => fn(event));

  async function open() {
    // setup may run once per page or process, so everybody waits on the same promise.
    opening ??= (async () => {
      const t = now();
      tell({ type: 'tunnel', state: 'opening' });
      try {
        await setup();
      } catch (e) {
        opening = null;
        tell({ type: 'tunnel', state: 'down', error: e.message });
        throw e;
      }
      up = true;
      const ms = Math.round(now() - t);
      tell({ type: 'tunnel', state: 'up', ms });
      return ms;
    })();
    return opening;
  }

  // A `spare` request is one the app can live without: fewer tries, and its failure does not close the road.
  async function send(url, init, label, { spare = false } = {}) {
    if (!up) throw new Error('No road is open. Nothing was sent.');
    const row = { label, host: new URL(url).hostname, method: init?.method ?? 'GET', road: 'mixnet', tries: 0, ms: null, ok: false };
    journal.push(row);
    let last;
    const limit = spare ? Math.min(2, tries) : tries;
    for (let i = 0; i < limit; i++) {
      row.tries = i + 1;
      const t = now();
      tell({ type: 'request', row });
      try {
        const res = await mixFetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
        if (res.status >= 500 || res.status === 429) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        row.ms = Math.round(now() - t);
        row.ok = true;
        tell({ type: 'request', row });
        return { status: res.status, text };
      } catch (e) {
        last = e;
        await pause(400 * (i + 1));
      }
    }
    tell({ type: 'request', row });
    if (spare) throw new Error(`${label} did not get through (${last?.message ?? 'no answer'}).`);
    // The gateway is gone. A tunnel can start only once per page, so the road stays shut from here on.
    up = false;
    tell({ type: 'tunnel', state: 'lost' });
    throw new Error(`${label} did not get through after ${tries} tries (${last?.message ?? 'no answer'}).`);
  }

  // JSON-RPC over the same road. Retrying is safe: reads change nothing, and a signed
  // transaction carries one nonce, so the chain can accept it only once.
  async function post(url, body, label, how) {
    const { text } = await send(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, label, how);
    try { return JSON.parse(text); } catch { throw new Error(`${label}: the answer was not JSON.`); }
  }

  return {
    open, send, post, journal,
    isUp: () => up,
    on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    async close() { up = false; await disconnect?.(); tell({ type: 'tunnel', state: 'down' }); },
  };
}
