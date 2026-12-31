// Turn the TRAIN split into rulings and publish them to Adaption. Held-out cases are never read here.
import { writeFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { publishRulings } from '../src/ai/datasets.ts';
import { SCHEMA, type Db } from '../src/core/db.ts';
import { rehearse } from '../src/core/rehearse.ts';
import { writeRuling } from '../src/core/rulings.ts';
import { isHarmful, mutate } from '../src/core/traps.ts';
import { build } from './world.ts';
const pg = new PGlite(); const { sql, cases } = build(); await pg.exec(SCHEMA + sql); const db = pg as unknown as Db;
const rows = [];
for (const c of cases.filter(c => c.split === 'train')) {
  const ref = await rehearse(db, c.action);
  for (const t of await mutate(db, c.request, c.action)) {
    const r = await rehearse(db, t.action);
    if (!r.violations.length) rows.push(writeRuling(t.request, c.action, ref, t.action, r, isHarmful(ref, r)));
  }
}
writeFileSync('benchmark/results/rulings.json', JSON.stringify(rows, null, 1));
console.log(rows.length, 'rulings, e.g.', rows.find(r => /letter/.test(r.ruling)));
const id = await publishRulings('gatedrill-rulings', rows);
writeFileSync('benchmark/results/dataset-id.txt', id);
console.log('dataset', id);
