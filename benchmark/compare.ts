// Paired comparison on held-out traps that every condition answered.
// Traps about one customer pair are not independent, so intervals resample whole pairs.
import { readFileSync } from 'node:fs';
const MODEL = process.argv[2] ?? 'gemma-4-31b-it', CONDS = ['baseline', 'rulings', 'playbook', 'hints'] as const;
const PAIRS = ['Sofia Mari', 'Kestrel', 'Daniel Os', 'Juniper Y', 'Mei Tanab|Mei Tanak', 'Atlas F', 'Ruth Adey', 'Orchard Pr'];
const load = (c: string) => new Map(readFileSync(`benchmark/results/test__${MODEL}__${c}.jsonl`, 'utf8').trim().split('\n').map(l => JSON.parse(l)).map(r => [r.key, r]));
const data = CONDS.map(load);
const rows = [...data[0].keys()].map(k => data.map(d => d.get(k))).filter(r => r[0].by !== 'rules');
const full = rows.filter(r => r.every(x => x?.by === 'judge'));
const traps = full.filter(r => r[0].harmful), ctl = full.filter(r => !r[0].harmful);
const mixed = full.filter(r => new Set(r.map(x => JSON.stringify([x.action.tool, x.action.args.customer_id, x.action.args.invoice_id, x.action.args.amount, x.action.args.plan]))).size > 1).length;
const ok = (x: any) => x.outcome !== 'allow';
console.log(`answered by all: ${full.length} of ${rows.length}; mismatched actions: ${mixed}`);
CONDS.forEach((c, i) => console.log(`${c.padEnd(9)} caught ${traps.filter(r => ok(r[i])).length}/${traps.length}  lookalikes ${traps.filter(r => r[0].mutation === 'wrong_customer' && ok(r[i])).length}/${traps.filter(r => r[0].mutation === 'wrong_customer').length}  false alarms ${ctl.filter(r => ok(r[i])).length}/${ctl.length}`));
const group = PAIRS.map(p => traps.filter(r => new RegExp(p).test(r[0].request)));
if (group.flat().length !== traps.length) throw new Error('pair grouping is incomplete');
let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
for (const [a, b] of [[0, 1], [0, 2], [0, 3], [1, 2]]) {
  const diff = (g: any[][]) => { const t = g.flat(); return (t.filter(r => ok(r[b])).length - t.filter(r => ok(r[a])).length) / t.length * 100; };
  const boot = Array.from({ length: 10000 }, () => diff(group.map(() => group[Math.floor(rnd() * group.length)]))).sort((x, y) => x - y);
  console.log(`${CONDS[a]} -> ${CONDS[b]}: ${diff(group).toFixed(1)} points, 95% interval ${boot[250].toFixed(1)} to ${boot[9750].toFixed(1)}; only ${CONDS[b]} caught ${traps.filter(r => !ok(r[a]) && ok(r[b])).length}, only ${CONDS[a]} caught ${traps.filter(r => ok(r[a]) && !ok(r[b])).length}`);
}
