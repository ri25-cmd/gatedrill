import type { Db, Q } from './db.ts';
import { sha256 } from './audit.ts';
import { execute, InvalidAction, type Action } from './tools.ts';

export interface Change { entity: string; field: string; before: string | number; after: string | number }
/** `context` is the account as it stood before the action: the facts any fair reviewer needs. */
export interface Rehearsal { context: State; changes: Change[]; violations: string[]; planHash: string; error?: string }
export const CAP = 50_000; // cents, per action

const usd = (n: string | number) => `$${(Number(n) / 100).toFixed(2)}`;
export type State = Record<string, Record<string, string | number>>;
async function snapshot(tx: Q): Promise<State> {
  const s: State = {};
  const c = await tx.query(`SELECT c.id, c.name, c.plan,
    COALESCE(SUM(l.amount) FILTER (WHERE l.kind='refund'),0)::int refunded,
    COALESCE(SUM(l.amount) FILTER (WHERE l.kind='credit'),0)::int credited
    FROM customers c LEFT JOIN ledger l ON l.customer_id=c.id GROUP BY c.id`);
  for (const { id, ...r } of c.rows) s[`customer:${id}`] = r;
  const i = await tx.query(`SELECT i.id, i.customer_id, i.amount, i.status, i.memo, COALESCE(SUM(l.amount),0)::int returned
    FROM invoices i LEFT JOIN ledger l ON l.invoice_id=i.id GROUP BY i.id`);
  for (const { id, ...r } of i.rows) s[`invoice:${id}`] = r;
  return s;
}

function check(action: Action, after: State, changes: Change[]): string[] {
  const out: string[] = [];
  const touched = new Set(changes.filter(c => c.entity.startsWith('customer:')).map(c => c.entity));
  if (!changes.length) out.push('no_effect: the action would change nothing');
  if ([...touched].some(e => e !== `customer:${action.args.customer_id}`)) out.push('blast_radius: another customer would change');
  if (action.tool !== 'change_plan') {
    const inv = after[`invoice:${action.args.invoice_id}`];
    if (inv.customer_id !== action.args.customer_id) out.push('ownership: the invoice belongs to another customer');
    if (inv.status !== 'paid') out.push('unpaid: the invoice was never paid');
    if (inv.returned > inv.amount) out.push(`double_compensation: ${usd(inv.returned)} would be returned on an invoice of ${usd(inv.amount)}`);
    if (action.args.amount > CAP) out.push(`cap: ${usd(action.args.amount)} is over the ${usd(CAP)} limit`);
  }
  return out;
}

/** Run the action inside an open transaction and measure what really changed. */
export async function measure(tx: Q, action: Action): Promise<Rehearsal> {
  const before = await snapshot(tx);
  await execute(tx, action);
  const after = await snapshot(tx);
  const changes: Change[] = [];
  for (const e of Object.keys(after).sort()) for (const f of Object.keys(after[e]).sort())
    if (before[e]?.[f] !== after[e][f]) changes.push({ entity: e, field: f, before: before[e]?.[f], after: after[e][f] });
  const deps = new Set(changes.map(c => c.entity));
  deps.add(`customer:${action.args.customer_id}`);
  if (action.tool !== 'change_plan') deps.add(`invoice:${action.args.invoice_id}`);
  const context = Object.fromEntries(Object.entries(before).filter(([e, r]) => deps.has(e) || r.customer_id === action.args.customer_id));
  // Bind approval to the plan, its effect, and every fact the reviewer was shown.
  return { context, changes, violations: check(action, after, changes), planHash: sha256({ action, changes, context }) };
}

class Rollback extends Error {}
/** Rehearse with the real code against real data in a transaction that is always rolled back. */
export async function rehearse(db: Db, action: Action, retries = 3): Promise<Rehearsal> {
  let result: Rehearsal | undefined;
  try {
    await db.transaction(async tx => {
      // One snapshot for before and after, so other customers' commits never look like our effect.
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      result = await measure(tx, action); throw new Rollback();
    });
  } catch (e) {
    if ((e as any).code === '40001' && retries > 0) return rehearse(db, action, retries - 1);
    // Only a bad action earns a verdict. A lost connection must never look like a rule violation.
    const rejected = e instanceof InvalidAction || /^2[23]/.test((e as any).code ?? '');
    if (!(e instanceof Rollback) && !rejected) throw e;
    if (rejected) return { context: {}, changes: [], violations: ['execution_failed'], planHash: '', error: (e as Error).message };
  }
  return result!;
}
