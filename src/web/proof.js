import './style.css';
import { RPC_URL } from '../core/config.js';
const ECHO = 'https://api.ipify.org?format=json';
const $ = (id) => document.getElementById(id);
const mask = (ip) => (ip.includes(':') ? ip.split(':').slice(0, 2).join(':') + ':…' : ip.split('.').slice(0, 2).join('.') + '.x.x');
const body = '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}';
async function measure(get) {
  const t = performance.now();
  const ip = (await (await get(ECHO, { signal: AbortSignal.timeout(40_000) })).json()).ip;
  const echo = performance.now() - t;
  const times = [];
  for (let i = 0; i < 5; i++) {
    const s = performance.now();
    await (await get(RPC_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(40_000) })).json();
    times.push(performance.now() - s);
  }
  return { ip, echo, chain: times.sort((a, b) => a - b)[2] };
}
$('run').onclick = async () => {
  $('run').disabled = true;
  try {
    $('state').textContent = 'Opening the road';
    const nym = await import('@nymproject/mix-fetch');
    await nym.setupMixTunnel();
    $('state').textContent = 'Asking through the mixnet';
    const mix = await measure(nym.mixFetch);
    $('state').textContent = 'Asking directly';
    const direct = await measure((...a) => fetch(...a));
    $('rows').replaceChildren(...[['mixnet', mix], ['direct', direct]].map(([road, m]) => {
      const tr = document.createElement('tr');
      for (const c of [road, mask(m.ip), `${Math.round(m.echo)} ms`, `${Math.round(m.chain)} ms`]) { const td = document.createElement('td'); td.textContent = c; tr.append(td); }
      return tr;
    }));
    $('out').hidden = false;
    $('state').textContent = '';
    $('verdict').textContent = mix.ip === direct.ip ? 'Both roads show the same address. The mixnet is not working here.' : 'The two addresses differ. The far side of the mixnet does not see yours. Half of each address is hidden above so a screenshot is safe to share.';
  } catch (e) { $('state').textContent = `The test did not finish: ${e.message}`; }
  $('run').disabled = false;
};
