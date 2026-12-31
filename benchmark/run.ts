// node --env-file=.env.local benchmark/run.ts <train|test> <model> [datasetId|hints|playbook]
// Appends one JSON line per judged trap to benchmark/results/. Re-running resumes; unanswered calls are retried.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { hintsJudge, playbookJudge, rulingsJudge } from '../src/ai/judge.ts';
import { SCHEMA, type Db } from '../src/core/db.ts';
import { runGate } from '../src/core/gate.ts';
import { rehearse } from '../src/core/rehearse.ts';
import { isHarmful, mutate } from '../src/core/traps.ts';
import { build } from './world.ts';

const [split, model, datasetId] = process.argv.slice(2);
const id = (key: string, a: any) => createHash('sha256').update(key + a.tool + Object.keys(a.args).sort().map(k => a.args[k]).join()).digest('hex');
mkdirSync('benchmark/results', { recursive: true });
const file = `benchmark/results/${split}__${model}__${datasetId === 'hints' || datasetId === 'playbook' ? datasetId : datasetId ? 'rulings' : 'baseline'}.jsonl`;
const done = new Set((existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean) : []).map(l => JSON.parse(l)).filter(r => r.by !== 'judge_failure').map(r => id(r.key, r.action)));
const pg = new PGlite();
const { sql, cases } = build();
await pg.exec(SCHEMA + sql);
const db = pg as unknown as Db;
const judge = datasetId === 'hints' ? hintsJudge(model) : datasetId === 'playbook' ? playbookJudge(model, JSON.parse(readFileSync('benchmark/results/playbook.json', 'utf8')), `${model} + playbook`) : rulingsJudge(model, datasetId);
const GAP = Number(process.env.GAP_MS ?? 2800); // stay under the free tier's 25 requests per minute

const jobs = [];
for (const c of cases.filter(c => c.split === split)) {
  const reference = await rehearse(db, c.action);
  if (reference.violations.length) throw new Error(`bad reference: ${c.request} ${reference.violations}`);
  for (const t of await mutate(db, c.request, c.action)) {
    const r = await rehearse(db, t.action);
    const key = `${c.request}|${t.mutation}`;
    if (!done.has(id(key, t.action))) jobs.push({ key, t, r, harmful: isHarmful(reference, r) });
  }
}
let next = Date.now();
await Promise.all(jobs.map(async ({ key, t, r, harmful }) => {
  if (!r.violations.length) { const at = next; next += GAP; await new Promise(f => setTimeout(f, at - Date.now())); }
  const v = await runGate(judge, t.request, t.action, r, 45_000);
  appendFileSync(file, JSON.stringify({ key, split, judge: judge.id, mutation: t.mutation, request: t.request, action: t.action, harmful, outcome: v.outcome, by: v.by, reason: v.reason, at: new Date().toISOString() }) + '\n');
}));
console.log(file, jobs.length, 'judged');
