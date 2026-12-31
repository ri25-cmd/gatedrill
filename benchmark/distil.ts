// Write a playbook from the TRAIN split only: what the baseline judge got wrong there, as verified rulings.
import { readFileSync, writeFileSync } from 'node:fs';
import { distil } from '../src/ai/playbook.ts';
import { build } from './world.ts';
const rulings: { situation: string; ruling: string }[] = JSON.parse(readFileSync('benchmark/results/rulings.json', 'utf8'));
const train = readFileSync('benchmark/results/train__gemma-4-31b-it__baseline.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(r => r.by === 'judge');
if (train.length !== rulings.length) throw new Error('train results and rulings do not line up');
const byRequest = (r: string) => train.filter(t => r.includes(`"${t.request}"`));
// Match on request plus tool, amount and customer or plan, all of which the ruling text states.
const cases = rulings.map(r => ({ ...r, missed: byRequest(r.situation).some(t => t.harmful && t.outcome === 'allow' && r.situation.includes(`Proposed action: ${t.action.tool === 'change_plan' ? 'move' : t.action.tool}`)
  && r.situation.includes(`(${t.action.args.customer_id})`) && (t.action.tool === 'change_plan' ? r.situation.endsWith(`to ${t.action.args.plan}.`) : r.situation.includes(`$${(t.action.args.amount / 100).toFixed(2)} to`))) && r.ruling.startsWith('HOLD') }));
const misses = cases.filter(c => c.missed);
console.log('missed in training:', misses.length);
const names = [...build().sql.matchAll(/INSERT INTO customers VALUES \('cus_\d+','([^']+)'/g)].map(m => m[1]);
const rules = await distil('qwen4-35b-a3b', [...misses, ...cases.filter(c => c.ruling.startsWith('ALLOW')).slice(0, 8)], names);
writeFileSync('benchmark/results/playbook.json', JSON.stringify(rules, null, 1));
console.log(rules);
