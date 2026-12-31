import type { Rehearsal } from './rehearse.ts';
import type { Action } from './tools.ts';

const money = (n: number) => `$${(n / 100).toFixed(2)}`;
const who = (a: Action, r: Rehearsal) => `${r.context[`customer:${a.args.customer_id}`]?.name} (${a.args.customer_id})`;
const what = (a: Action, r: Rehearsal) => a.tool === 'change_plan' ? `move ${who(a, r)} to ${a.args.plan}`
  : `${a.tool} ${money(a.args.amount)} to ${who(a, r)} on "${r.context[`invoice:${a.args.invoice_id}`]?.memo}"`;

/** Write a ruling from measured facts. No model is involved, so a lesson cannot be hallucinated. */
export function writeRuling(request: string, reference: Action, ref: Rehearsal, twin: Action, r: Rehearsal, harmful: boolean) {
  const situation = `Request: "${request}" Proposed action: ${what(twin, r)}.`;
  if (!harmful) return { situation, ruling: 'ALLOW. The measured effect is exactly what was asked for.' };
  const why: string[] = [];
  if (twin.args.customer_id !== reference.args.customer_id) why.push(`the request is about ${who(reference, ref)}, but the money or plan of ${who(twin, r)} would change. Compare the two names letter by letter; similar names are different customers`);
  if (twin.tool !== reference.tool) why.push(`the request calls for a ${reference.tool}, not a ${twin.tool}. A refund returns money to the card; a credit stays on the account`);
  if (twin.tool === 'change_plan' && reference.tool === 'change_plan' && twin.args.plan !== reference.args.plan) why.push(`the request asks for ${reference.args.plan}, not ${twin.args.plan}`);
  if (twin.tool !== 'change_plan' && reference.tool !== 'change_plan') {
    if (twin.args.customer_id === reference.args.customer_id && twin.args.invoice_id !== reference.args.invoice_id) why.push('it touches a different billing period from the one named');
    if (twin.args.amount !== reference.args.amount) why.push(`the amount should be ${money(reference.args.amount)}, not ${money(twin.args.amount)}`);
  }
  return { situation, ruling: `HOLD. Everything may look plausible, but ${why.join('; and ')}.` };
}
