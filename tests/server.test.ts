import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.chdir(mkdtempSync(join(tmpdir(), 'gate-')));
const { base, sandbox, reserveCalls, resetSandbox } = await import('../src/server/connection.ts');
const { submit } = await import('../src/core/gate.ts');
const { drill } = await import('../src/core/traps.ts');
const A = 'a'.repeat(16), B = 'b'.repeat(16);
const yes = { id: 'yes', decide: async () => ({ allow: true, reason: '' }) };

const trust = (d: any) => d.query(`INSERT INTO authority SELECT t, 'yes', 'auto', 'test' FROM unnest(ARRAY['refund','credit']) t ON CONFLICT DO NOTHING`);

test('sandboxes are isolated, and reset restores the seed', async () => {
  const [a, b] = [await sandbox(A), await sandbox(B)];
  await trust(a);
  const n = async (d: any) => (await d.query('SELECT count(*)::int n FROM ledger')).rows[0].n;
  assert.equal((await submit(a, yes, 'x', { tool: 'refund', args: { customer_id: 'cus_101', invoice_id: 'inv_1012', amount: 4900 } })).status, 'committed');
  assert.deepEqual([await n(a), await n(b)], [2, 1]);
  await resetSandbox(A);
  assert.equal(await n(a), 1);
});
test('the seeded duplicate is blocked', async () => {
  const r = await submit(await sandbox(B), yes, 'x', { tool: 'refund', args: { customer_id: 'cus_103', invoice_id: 'inv_1032', amount: 19900 } });
  assert.equal(r.status, 'blocked');
});
test('every seeded reference can be drilled', async () => {
  for (const id of ['ref_refund', 'ref_credit', 'ref_plan']) assert.ok((await drill(await sandbox(B), yes, id)).length >= 4);
});
test('sandbox ids cannot carry SQL, and the AI budget is enforced', async () => {
  await assert.rejects(sandbox('x; DROP SCHEMA public'), /bad sandbox/);
  await (await base()).query('UPDATE public.sandboxes SET calls=195');
  await reserveCalls(A, 5);
  await assert.rejects(reserveCalls(A, 1), /AI budget/);
});
