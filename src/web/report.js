// The routing report for the letters handled in this tab, as Markdown. It holds no address and no file name.
import { NYM_API_HOST } from '../core/config.js';

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

export function flowsOf(journal) {
  const by = new Map();
  for (const r of journal) {
    const key = `${r.label} ${r.host}`;
    const f = by.get(key) ?? { label: r.label, host: r.host, sent: 0, answered: 0, ms: [] };
    f.sent++;
    if (r.ok) { f.answered++; f.ms.push(r.ms); }
    by.set(key, f);
  }
  return [...by.values()].map((f) => ({ ...f, median: f.ms.length ? Math.round(median(f.ms)) : null }));
}

export function reportText({ journal, tunnelMs, exits }) {
  const lines = ['# Routing report for this tab', '', `Tunnel setup: ${tunnelMs == null ? 'not opened' : (tunnelMs / 1000).toFixed(1) + ' s'} (counted apart from the requests below)`, '',
    '## Requests the app made', '', '| Flow | Host | Road | Sent | Answered | Median |', '| --- | --- | --- | --- | --- | --- |'];
  for (const f of flowsOf(journal)) lines.push(`| ${f.label} | ${f.host} | mixnet | ${f.sent} | ${f.answered} | ${f.median ?? '-'} ms |`);
  lines.push('', '## Direct connections the tunnel itself needs', '', '| Connection | Host | Why |', '| --- | --- | --- |',
    `| Network directory | ${NYM_API_HOST} | Lists the gateways. Sees that this address uses Nym, not what for. |`,
    '| Entry gateway | chosen at random, wss | First hop into the mixnet. Same limit. |');
  if (exits) {
    lines.push('', '## Attempts to go around the mixnet', '', '| Exit | Result | Stopped by |', '| --- | --- | --- |');
    for (const e of exits) lines.push(`| ${e.name} | ${e.reached ? 'REACHED THE NODE' : 'blocked'} | ${e.stoppedBy ?? '-'} |`);
  }
  return lines.join('\n') + '\n';
}
