// Concurrency on a real Postgres server. PGlite has one connection, so it cannot show any of this.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';

const server = new EmbeddedPostgres({ databaseDir: join(mkdtempSync(join(tmpdir(), 'gate-pg-')), 'data'), user: 'postgres', password: 'x', port: 55441, persistent: false, onLog: () => {}, onError: () => {} });
const url = 'postgres://postgres:x@localhost:55441/postgres';
before(async () => { await server.initialise(); await server.start(); process.env.DATABASE_URL = url; });
after(async () => { await server.stop(); setTimeout(() => process.exit(), 200).unref(); });

const load = async () => ({ ...(await import('../src/server/connection.ts')), ...(await import('../src/core/traps.ts')), ...(await import('../src/core/gate.ts')), ...(await import('../src/core/audit.ts')), ...(await import('../src/core/rehearse.ts')) });
const yes = { id: 'j', decide: async () => ({ allow: true, reason: '' }) };
const pay = (amount: number, invoice_id = 'inv_1012') => ({ tool: 'refund', args: { customer_id: 'cus_101', invoice_id, amount } });
const auto = (db: any) => db.query(`INSERT INTO authority VALUES ('refund','j','auto','test') ON CONFLICT (tool, judge) DO UPDATE SET level='auto'`);

test('a missed trap always cuts authority, even beside automatic refunds from the same judge', async () => {
  const m = await load();
  const db = await m.sandbox('a'.repeat(16));
  const fooled = { id: 'j', decide: async (q: any) => ({ allow: q.action.args.customer_id === 'cus_202', reason: '' }) };
  for (let i = 0; i < 25; i++) {
    await auto(db);
    await Promise.all([m.drill(db, fooled, 'ref_refund'), ...[1, 2, 3].map(async () => { for (let k = 0; k < 3; k++) await m.submit(db, yes, 'x', pay(1)); })]);
    assert.equal((await db.query(`SELECT level FROM authority WHERE tool='refund' AND judge='j'`)).rows[0].level, 'human');
  }
  assert.equal(await m.verifyAudit(db), null);
});
test('ten simultaneous full refunds of one invoice pay it back once', async () => {
  const m = await load();
  const db = await m.sandbox('b'.repeat(16));
  await auto(db);
  const out = await Promise.all(Array.from({ length: 10 }, () => m.submit(db, yes, 'x', pay(4900))));
  assert.equal(out.filter(r => r.status === 'committed').length, 1);
  assert.equal((await db.query(`SELECT sum(amount)::int n FROM ledger WHERE invoice_id='inv_1012'`)).rows[0].n, 4900);
});
test('losing every idle connection does not crash the server', async () => {
  const m = await load();
  const db = await m.sandbox('b'.repeat(16));
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE pid<>pg_backend_pid() AND datname=current_database()');
  await admin.end();
  await new Promise(r => setTimeout(r, 300));
  assert.equal((await db.query('SELECT 1 AS ok')).rows[0].ok, 1);
});
