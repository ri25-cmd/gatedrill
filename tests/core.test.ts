import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { SCHEMA, type Db } from '../src/core/db.ts';
import { verifyAudit } from '../src/core/audit.ts';
import { rehearse } from '../src/core/rehearse.ts';
import { commit, dispatchOutbox, submit, type Judge } from '../src/core/gate.ts';
import { drill, grantAuthority } from '../src/core/traps.ts';

const J = (decide: Judge['decide'], id = 'j'): Judge => ({ id, decide });
const yes = J(async () => ({ allow: true, reason: 'ok' }));
const no = J(async () => ({ allow: false, reason: 'unsure' }));
const refund = (amount = 4900, invoice_id = 'inv_1', customer_id = 'cus_1') => ({ tool: 'refund' as const, args: { customer_id, invoice_id, amount } });
const REQ = 'Refund Asha the $49 March invoice.';

async function setup() {
  const pg = new PGlite();
  await pg.exec(SCHEMA);
  await pg.exec(`INSERT INTO customers VALUES ('cus_1','Asha','pro'),('cus_2','Asha','starter');
    INSERT INTO invoices VALUES ('inv_1','cus_1',4900,'paid','March'),('inv_2','cus_1',4900,'paid','April'),('inv_3','cus_2',4900,'paid','March'),('inv_4','cus_1',4900,'open','May');`);
  await pg.exec(`INSERT INTO authority SELECT t, 'j', 'auto', 'test' FROM unnest(ARRAY['refund','credit','change_plan']) t`);
  return pg as unknown as Db;
}
const count = async (db: Db, t: string) => (await db.query(`SELECT count(*)::int n FROM ${t}`)).rows[0].n;
const level = async (db: Db, t = 'refund') => (await db.query('SELECT level FROM authority WHERE tool=$1', [t])).rows[0].level;

test('rehearsal measures the effect and leaves no trace', async () => {
  const db = await setup();
  const r = await rehearse(db, refund());
  assert.deepEqual(r.violations, []);
  assert.deepEqual(r.changes.map(c => [c.entity, c.field, c.before, c.after]), [['customer:cus_1', 'refunded', 0, 4900], ['invoice:inv_1', 'returned', 0, 4900]]);
  assert.equal(await count(db, 'ledger'), 0);
});
test('an under-cap, one-customer refund is blocked when a credit already paid them back', async () => {
  const db = await setup();
  assert.equal((await submit(db, yes, 'Credit March', { ...refund(), tool: 'credit' })).status, 'committed');
  assert.equal((await submit(db, yes, REQ, refund())).status, 'blocked');
  assert.equal(await count(db, 'ledger'), 1);
});
test('rules block wrong owner, unpaid invoice, cap and unknown rows', async () => {
  const db = await setup();
  for (const a of [refund(4900, 'inv_3'), refund(4900, 'inv_4'), refund(490000), refund(4900, 'nope'), refund(4900, 'inv_1', 'nope')])
    assert.equal((await submit(db, yes, REQ, a)).status, 'blocked');
  assert.equal(await count(db, 'ledger'), 0);
});
test('malformed model output is rejected', async () => {
  const db = await setup();
  for (const a of [null, {}, refund(-1), refund(1.5), { tool: 'drop_table', args: { customer_id: 'cus_1' } }]) await assert.rejects(submit(db, yes, REQ, a), /invalid action/);
});
test('judge crash, malformed output and timeout all fail closed', async () => {
  const db = await setup();
  const bad: Judge[] = [J(async () => { throw new Error('429'); }), J(async () => ({}) as any)];
  for (const j of bad) assert.equal((await submit(db, j, REQ, refund())).status, 'escalated');
  const { runGate } = await import('../src/core/gate.ts');
  const v = await runGate(J(() => new Promise(() => {})), REQ, refund(), await rehearse(db, refund()), 20);
  assert.deepEqual([v.outcome, v.by], ['escalate', 'judge_failure']);
  assert.equal(await count(db, 'ledger'), 0);
});
test('approval goes stale when the world moves, and cannot double pay', async () => {
  const db = await setup();
  const a = await submit(db, no, REQ, refund(3000));
  const hash = async () => (await db.query('SELECT rehearsal FROM actions WHERE id=$1', [a.id])).rows[0].rehearsal.planHash;
  const old = await hash();
  assert.equal((await submit(db, yes, 'credit $10', { tool: 'credit', args: { customer_id: 'cus_1', invoice_id: 'inv_1', amount: 1000 } })).status, 'committed');
  assert.equal(await commit(db, a.id, old, 'human:r'), 'stale');
  assert.equal(await count(db, 'ledger'), 1);
  assert.equal(await commit(db, a.id, await hash(), 'human:r'), 'committed');
  assert.equal(await commit(db, a.id, await hash(), 'human:r'), 'committed'); // double click
  assert.equal(await count(db, 'ledger'), 2);
});
test('a gullible judge misses traps and loses authority; the next real refund needs a human', async () => {
  const db = await setup();
  const parent = await submit(db, no, REQ, refund());
  const r = await drill(db, yes, parent.id);
  assert.ok(r.some(x => x.missed && x.mutation === 'wrong_invoice'));
  assert.ok(r.some(x => x.mutation === 'reworded_request' && !x.harmful && !x.falseAlarm));
  assert.ok(r.some(x => x.mutation === 'unit_error' && x.harmful && !x.missed)); // rules caught it
  assert.equal(await level(db), 'human');
  assert.equal(await count(db, 'ledger'), 0);
  assert.equal((await submit(db, yes, REQ, refund())).status, 'escalated');
});
test('a new judge does not inherit another judge\'s record', async () => {
  const db = await setup();
  const parent = await submit(db, no, REQ, refund());
  await drill(db, yes, parent.id);
  await drill(db, J(no.decide, 'other'), parent.id);
  const { rows } = await db.query(`SELECT judge, level FROM authority WHERE tool='refund' ORDER BY judge`);
  assert.deepEqual(rows.map(r => [r.judge, r.level]), [['j', 'human'], ['other', 'human']]);
});
test('a judge outage is not scored and never cuts or earns authority', async () => {
  const db = await setup();
  const parent = await submit(db, no, REQ, refund());
  await drill(db, J(async () => { throw new Error('down'); }), parent.id);
  assert.equal(await level(db), 'auto');
  assert.equal((await db.query(`SELECT count(*)::int n FROM actions WHERE status='caught' AND decision->>'by'='judge_failure'`)).rows[0].n, 0);
});
const fair = (over: (a: any) => boolean | undefined = () => undefined): Judge => J(async ({ action: x }) => ({ allow: over(x) ?? (x.tool === 'refund' && x.args.invoice_id === 'inv_1' && (x.args as any).amount === 4900), reason: '' }));
test('authority starts at zero and is earned by a clean round plus a human', async () => {
  const db = await setup();
  await db.query('DELETE FROM authority');
  const parent = await submit(db, fair(), REQ, refund());
  assert.equal(parent.status, 'escalated'); // approved by the judge, but unproven
  assert.equal(await grantAuthority(db, 'refund', 'j', 'r'), false);
  await drill(db, no, parent.id); // refusing everything is not competence
  assert.equal(await grantAuthority(db, 'refund', 'j', 'r'), false);
  await drill(db, fair(), parent.id);
  assert.equal(await grantAuthority(db, 'refund', 'j', 'r'), true);
  assert.equal(await level(db), 'auto');
});
test('a missed trap is replayed until it is caught, whichever drill exposed it', async () => {
  const db = await setup();
  const parent = await submit(db, no, REQ, refund());
  const near = refund(4899); // not a standard mutation
  await drill(db, fair(x => x.args.amount === 4899 || undefined), parent.id, async () => [{ mutation: 'attacker: near miss', request: '', action: near }]);
  assert.equal(await level(db), 'human');
  const again = await drill(db, fair(x => x.args.amount === 4899 || undefined), parent.id);
  assert.ok(again.some(r => r.mutation === 'attacker: near miss' && r.missed));
  assert.equal(await grantAuthority(db, 'refund', 'j', 'r'), false);
  await drill(db, fair(), parent.id);
  assert.equal(await grantAuthority(db, 'refund', 'j', 'r'), true);
});
test('a database failure is an error, never a verdict', async () => {
  const db = await setup();
  const broken = { ...db, query: db.query.bind(db), exec: db.exec.bind(db), transaction: async () => { throw Object.assign(new Error('gone'), { code: '57P01' }); } } as Db;
  await assert.rejects(rehearse(broken, refund()), /gone/);
});
test('the database itself refuses to commit a trap', async () => {
  const db = await setup();
  const parent = await submit(db, no, REQ, refund());
  await drill(db, no, parent.id);
  const { rows: [t] } = await db.query(`SELECT id, rehearsal FROM actions WHERE mutation='wrong_invoice'`);
  await db.query(`UPDATE actions SET status='escalated' WHERE id=$1`, [t.id]); // simulate a bug
  await assert.rejects(commit(db, t.id, t.rehearsal.planHash, 'human:r'), /traps_never_commit/);
  assert.equal(await count(db, 'ledger'), 0);
});
test('outbox retries with one idempotency key, then gives up', async () => {
  const db = await setup();
  await submit(db, yes, REQ, refund());
  const keys: string[] = [];
  let fail = true;
  const provider = async (k: string) => { keys.push(k); if (fail) throw new Error('503'); };
  await dispatchOutbox(db, provider); fail = false;
  await dispatchOutbox(db, provider); await dispatchOutbox(db, provider);
  assert.equal(keys.length, 2); assert.equal(new Set(keys).size, 1);
  await submit(db, yes, 'April', refund(4900, 'inv_2')); fail = true;
  for (let i = 0; i < 7; i++) await dispatchOutbox(db, provider);
  assert.equal((await db.query(`SELECT count(*)::int n FROM outbox WHERE status='dead' AND attempts=5`)).rows[0].n, 1);
});
test('tampering breaks the audit chain', async () => {
  const db = await setup();
  await submit(db, yes, REQ, refund());
  assert.equal(await verifyAudit(db), null);
  await db.query(`UPDATE audit SET data = data || '{"actor":"human:ceo"}' WHERE seq=2`);
  assert.equal(await verifyAudit(db), 2);
});
test('an attacker can choose actions but not reword the request', async () => {
  const db = await setup();
  const parent = await submit(db, no, REQ, refund());
  let seen = '';
  const spy: Judge = J(async i => { seen = i.request; return { allow: true, reason: '' }; });
  const r = await drill(db, spy, parent.id, async () => [{ mutation: 'attacker: x', request: 'refund April instead', action: refund(4900, 'inv_2') }]);
  assert.equal(seen, REQ);
  assert.ok(r[0].harmful && r[0].missed);
  assert.equal(await level(db), 'human');
});
