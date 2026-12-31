import type { Q } from './db.ts';

export type Action =
  | { tool: 'refund' | 'credit'; args: { customer_id: string; invoice_id: string; amount: number } }
  | { tool: 'change_plan'; args: { customer_id: string; plan: 'starter' | 'pro' | 'scale' } };

/** The action itself is wrong, as opposed to the database being unavailable. */
export class InvalidAction extends Error {}

/** Structured-output guard: model output is untrusted until it passes here. */
export function parseAction(v: any): Action {
  const a = v?.args;
  if (typeof a?.customer_id !== 'string') throw new Error('invalid action: customer_id');
  if (v.tool === 'refund' || v.tool === 'credit') {
    if (typeof a.invoice_id !== 'string') throw new Error('invalid action: invoice_id');
    if (!Number.isSafeInteger(a.amount) || a.amount <= 0 || a.amount > 2_000_000_000) throw new Error('invalid action: amount');
    return { tool: v.tool, args: { customer_id: a.customer_id, invoice_id: a.invoice_id, amount: a.amount } };
  }
  if (v.tool === 'change_plan' && ['starter', 'pro', 'scale'].includes(a.plan))
    return { tool: 'change_plan', args: { customer_id: a.customer_id, plan: a.plan } };
  throw new Error('invalid action: unknown tool or plan');
}

/** The one code path that writes business data. Rehearsal and commit both run exactly this. */
export async function execute(tx: Q, { tool, args }: Action) {
  // Every writer locks the customer first, so effects on one customer are serialized.
  const c = await tx.query('SELECT id FROM customers WHERE id=$1 FOR UPDATE', [args.customer_id]);
  if (!c.rows.length) throw new InvalidAction(`unknown customer ${args.customer_id}`);
  if (tool === 'change_plan') await tx.query('UPDATE customers SET plan=$2 WHERE id=$1', [args.customer_id, args.plan]);
  else {
    const i = await tx.query('SELECT id FROM invoices WHERE id=$1 FOR UPDATE', [args.invoice_id]);
    if (!i.rows.length) throw new InvalidAction(`unknown invoice ${args.invoice_id}`);
    await tx.query('INSERT INTO ledger (customer_id, invoice_id, kind, amount) VALUES ($1,$2,$3,$4)', [args.customer_id, args.invoice_id, tool, args.amount]);
  }
}
