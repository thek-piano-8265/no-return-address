import { refused } from './guard.js';
import './style.css';
import { generatePrivateKey } from 'viem/accounts';
import { makeRoad } from '../core/road.js';
import { makeChain } from '../core/chain.js';
import { newSalt, sealBytes, sealMatches, toHex } from '../core/seal.js';
import { makeSlip, readSlip, lockStub, openStub } from '../core/slip.js';
import { CHAIN_ID, REGISTRY } from '../core/config.js';
import { tryEveryExit } from './escape.js';
import { reportText } from './report.js';

const $ = (id) => document.getElementById(id);
const show = (el, on = true) => { el.hidden = !on; };
const el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;

// The mixnet client is large, so it is fetched from this site only when a road is wanted.
let nym;
const road = makeRoad({
  setup: async () => { nym ??= await import('@nymproject/mix-fetch'); await nym.setupMixTunnel(); },
  fetch: (...a) => nym.mixFetch(...a),
  disconnect: () => nym?.disconnectMixTunnel(),
});
const chain = makeChain(road.post);

const state = { bytes: null, salt: null, seal: null, sender: null, busy: false, tunnelMs: null, exits: null, last: null };

/* ---------- views ---------- */
function route() {
  const want = ['post', 'check', 'road'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'post';
  for (const v of document.querySelectorAll('.view')) show(v, v.id === want);
  for (const a of document.querySelectorAll('nav a')) a.hash.slice(1) === want ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  scrollTo(0, 0);
}
addEventListener('hashchange', route);
route();

/* ---------- road ---------- */
road.on((e) => {
  if (e.type === 'tunnel') {
    if (e.ms) state.tunnelMs = e.ms;
    $('roadState').dataset.state = e.state;
    $('roadState').textContent = { opening: 'Opening the road', up: 'Road open, mixnet only', down: 'Road closed', lost: 'Road lost, reload the page' }[e.state];
    $('openRoad').disabled = e.state !== 'down';
    $('openRoad').textContent = { opening: 'Opening the road', up: 'Road is open', down: 'Open the road', lost: 'Reload the page' }[e.state];
    if (e.state === 'lost') { state.lost = true; $('openRoad').disabled = false; $('openRoad').onclick = () => location.reload(); }
  } else drawLog();
});
function drawLog() {
  $('log').replaceChildren(...road.journal.map((r) => {
    const tr = el('tr');
    const th = el('th', r.label); th.scope = 'row';
    tr.append(th, el('td', r.host), el('td', r.road), el('td', r.tries), el('td', r.ok ? secs(r.ms) : r.tries > 1 ? 'trying again' : 'on its way'));
    return tr;
  }));
}
$('openRoad').onclick = () => road.open().catch(() => {});
$('escape').onclick = async () => {
  $('escape').disabled = true;
  state.exits = await tryEveryExit();
  $('escape').disabled = false;
  const out = state.exits.filter((x) => x.reached).length;
  $('exits').replaceChildren(el('h2', out ? `${out} of ${state.exits.length} exits are open. Do not use this page.` : `All ${state.exits.length} exits are shut.`),
    ...state.exits.map((x) => { const p = el('p', null, x.reached ? 'open' : ''); p.append(el('b', x.name), x.reached ? 'Reached the node directly' : x.stoppedBy); return p; }));
  show($('exits'));
};
$('saveReport').onclick = () => save('routing-report.md', reportText({ journal: road.journal, tunnelMs: state.tunnelMs, exits: state.exits }), 'text/markdown');

function save(name, text, type = 'application/json') {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- post ---------- */
const trouble = (id, text) => { $(id).textContent = text ?? ''; show($(id), Boolean(text)); };

async function take(file) {
  if (!file || state.busy) return;
  trouble('trouble');
  state.bytes = new Uint8Array(await file.arrayBuffer());
  state.salt = newSalt();
  state.seal = toHex(await sealBytes(state.bytes, state.salt));
  state.bytes = null; // the seal is all that is needed from here on
  $('fileName').textContent = file.name;
  $('sealText').textContent = state.seal;
  show($('drop'), false); show($('sealed')); show($('changeFile'));
  show($('postmark'), false); show($('receipt'), false); show($('steps'), false); show($('counter'));
  $('postBtn').disabled = false;
}
$('file').onchange = (e) => take(e.target.files[0]);
$('changeFile').onclick = () => { $('file').value = ''; $('file').click(); };
for (const t of ['dragover', 'drop']) document.addEventListener(t, (e) => e.preventDefault());
$('envelope').addEventListener('dragover', () => $('drop').classList.add('over'));
$('envelope').addEventListener('dragleave', () => $('drop').classList.remove('over'));
$('envelope').addEventListener('drop', (e) => { $('drop').classList.remove('over'); take(e.dataTransfer.files[0]); });

const STEPS = [['road', 'Open the road', 'about 10 seconds'], ['sponsor', 'Ask the gas sponsor', 'no wallet needed'], ['send', 'Hand over the letter', 'signed on this device'], ['postmark', 'Wait for the postmark', 'usually a few seconds']];
function step(name) {
  const at = STEPS.findIndex((s) => s[0] === name);
  $('steps').replaceChildren(...STEPS.map(([, title, note], i) => {
    const li = el('li', title, name === 'done' || i < at ? 'done' : i === at ? 'now' : '');
    if (i === at) li.setAttribute('aria-current', 'step');
    li.append(el('small', note));
    return li;
  }));
  show($('steps'));
}

$('postBtn').onclick = async () => {
  if (state.busy || !state.seal) return;
  state.busy = true;
  trouble('trouble'); show($('counter'), false); show($('changeFile'), false);
  let handed = false;
  try {
    step('road');
    await road.open();
    const minutes = Number($('delay').value);
    if (minutes) await holdFor(crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32 * minutes * 60_000);
    const sender = state.sender ?? { privateKey: generatePrivateKey(), slips: [] };
    const onStep = (s) => { step(s); if (s === 'send') handed = true; };
    const out = sender.slips.length
      ? await chain.sendNext(sender.privateKey, sender.slips[0].agentId, sender.slips.length, state.seal, onStep)
      : await chain.sendFirst(sender.privateKey, state.seal, onStep);
    const slip = makeSlip({ agentId: out.agentId, index: out.index, salt: toHex(state.salt), seal: state.seal, tx: out.hash, chainId: CHAIN_ID, registry: REGISTRY });
    sender.slips.push(slip);
    state.sender = sender; state.last = slip;
    step('done');
    postmark(out.time, Number(out.receipt.blockNumber));
    $('sender').textContent = `#${out.agentId}`;
    $('block').textContent = Number(out.receipt.blockNumber).toLocaleString('en-US');
    show($('receipt'));
  } catch (e) {
    show($('steps'), false); show($('counter')); show($('changeFile'));
    trouble('trouble', state.lost ? 'The gateway went away and the road is lost. Reload this page to open another, then post again. If the first copy did arrive, it is one more unreadable seal from a key that no longer exists.'
      : !road.isUp() ? 'The road did not open, so nothing was sent. Try again; the app picks a different gateway each time.'
      : handed && e.hash ? `${e.message} Open "Check a letter" later, or post again.` : e.message);
  }
  state.busy = false;
};
function holdFor(ms) {
  const end = Date.now() + ms;
  $('steps').querySelector('.now small').textContent = 'open; waiting for a random moment. Keep this tab open.';
  return new Promise((done) => { const t = setInterval(() => { if (Date.now() >= end) { clearInterval(t); done(); } }, 500); });
}
function postmark(time, block) {
  const iso = new Date(time * 1000).toISOString();
  const day = new Date(time * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).toUpperCase();
  $('pmDay').textContent = day;
  $('pmTime').textContent = iso.slice(11, 19) + ' UTC';
  $('pmRing').textContent = `BNB CHAIN TESTNET · BLOCK ${block} ·`;
  $('postmark').setAttribute('aria-label', `Postmark: block ${block}, ${iso}`);
  $('postmark').removeAttribute('hidden');
  $('postmark').classList.remove('land'); void $('postmark').getBoundingClientRect(); $('postmark').classList.add('land');
}
$('saveSlip').onclick = () => save(`opening-slip-${state.last.agentId}-${state.last.index + 1}.json`, JSON.stringify(state.last, null, 2));
$('saveStub').onclick = async () => {
  try {
    $('lockState').textContent = 'Locking';
    const stub = await lockStub(state.sender, $('lockPass').value);
    save(`sender-stub-${state.last.agentId}.json`, JSON.stringify(stub, null, 2));
    $('lockPass').value = '';
    $('lockState').textContent = 'Saved. The passphrase is stored nowhere.';
  } catch (e) { $('lockState').textContent = e.message; }
};
$('another').onclick = () => { $('file').value = ''; $('file').click(); };
$('stubOpen').onclick = async () => {
  try {
    const f = $('stubFile').files[0];
    if (!f) throw new Error('Choose the stub file first.');
    $('stubState').textContent = 'Opening';
    state.sender = await openStub(await f.text(), $('stubPass').value);
    $('stubPass').value = '';
    $('stubState').textContent = `This letter will go out under sender #${state.sender.slips[0].agentId}, as letter ${state.sender.slips.length + 1}.`;
  } catch (e) { $('stubState').textContent = e.message; }
};

/* ---------- check ---------- */
$('chkBtn').onclick = async () => {
  trouble('chkTrouble'); show($('verdict'), false);
  const file = $('chkFile').files[0];
  const slipFile = $('chkSlip').files[0];
  if (!file || !slipFile) return trouble('chkTrouble', 'Choose both the file and its opening slip.');
  $('chkBtn').disabled = true;
  try {
    const slip = readSlip(await slipFile.text());
    if (!(await sealMatches(new Uint8Array(await file.arrayBuffer()), slip.salt, slip.seal))) {
      verdict(false, 'This is not the sealed file.', 'The file and the slip do not belong together. One changed letter in the file is enough to cause this. Nothing was asked of the network.');
    } else {
      $('chkBtn').textContent = road.isUp() ? 'Reading the block' : 'Opening the road';
      await road.open();
      $('chkBtn').textContent = 'Reading the block';
      const p = await chain.postmarkOf(slip);
      if (!p.found) verdict(false, 'The chain does not carry this seal.', `Transaction ${slip.tx} does not hold it for sender #${slip.agentId}.`);
      else verdict(true, 'This exact file was sealed by', `Sender #${slip.agentId}, letter ${slip.index + 1}, block ${p.block.toLocaleString('en-US')}. ${p.nodes === 2 ? 'Two separate nodes agree on the block.' : 'Only one node answered, so check again later for a second opinion.'}`, p.time);
    }
  } catch (e) {
    trouble('chkTrouble', state.lost ? 'The gateway went away and the road is lost. Reload this page and check again.' : road.isUp() || /slip/.test(e.message) ? e.message : 'The road did not open, so nothing was asked. Try again.');
  }
  $('chkBtn').disabled = false; $('chkBtn').textContent = 'Check this letter';
};
function verdict(good, title, text, time) {
  const v = $('verdict');
  v.className = good ? 'verdict' : 'verdict no';
  v.replaceChildren(el('h2', title));
  if (time) { const t = el('time', new Date(time * 1000).toUTCString().replace('GMT', 'UTC')); t.dateTime = new Date(time * 1000).toISOString(); v.append(t); }
  v.append(el('p', text));
  if (good) v.append(el('p', 'This shows the file existed by then. It does not show who wrote it or whether it is true.'));
  show(v);
}

if (import.meta.env.DEV) Object.assign(window, { __nra: { road, chain, state, refused } });
