// Deterministic synthetic world. Train and held-out cases share no customers and no request wording.
export interface Case { split: 'train' | 'test'; request: string; action: any }
const PEOPLE = {
  train: [['Lena Fischer', 'Lena Fisher'], ['Omar Haddad', 'Omar Hadid'], ['Bluebird Cafe', 'Bluebird Catering'], ['Priya Nair', 'Priya Nayar'], ['Cobalt Studio', 'Cobalt Systems'], ['Jon Larsen', 'Jon Larson']],
  test: [['Sofia Marin', 'Sofia Marino'], ['Kestrel Labs', 'Kestrel Legal'], ['Daniel Osei', 'Daniel Osman'], ['Juniper Yoga', 'Juniper Yards'], ['Mei Tanaka', 'Mei Tanabe'], ['Atlas Freight', 'Atlas Fitness'], ['Ruth Adeyemi', 'Ruth Adeyinka'], ['Orchard Primary', 'Orchard Press']],
};
const WORDS = {
  train: {
    refund: ['Please refund {n} in full for {m}, back to the card.', '{n} was billed for {m} by mistake. Return the whole charge to their card.'],
    credit: ['{n} should get the full {m} charge back as account credit.', 'Service was down in {m}. Credit {n} the entire month on their account.'],
    plan: ['Move {n} to the {p} plan.', '{n} asked to switch to {p}.'],
  },
  test: {
    refund: ['Hi, {n} here. I cancelled before {m} and still got charged. I want all of it back on my card please', 'ticket 4471: duplicate signup. reverse the {m} payment for {n}, full amount, original payment method', 'Our client {n} disputes {m}. We agreed to give them their money back for that month.'],
    credit: ['{n} is staying with us but {m} was unusable, so take the whole month off what they owe next.', 'As promised on the call: full goodwill credit to {n} for {m}, no card refund.', 'Can {n} have {m} back on their balance? They would rather keep it with us than get it on the card.'],
    plan: ['{n} has outgrown the current tier, {p} from now on please', 'Finance signed off, put {n} on {p}.', 'hey can you switch {n} over to {p}? thanks'],
  },
};
const MONTHS = ['September 2026', 'October 2026', 'November 2026'];
const PRICE = { starter: 1900, pro: 4900, scale: 19900 } as const;

export function build(): { sql: string; cases: Case[] } {
  const sql: string[] = [], cases: Case[] = [];
  let n = 0;
  for (const split of ['train', 'test'] as const) PEOPLE[split].forEach((pair, i) => {
    const plan = (['starter', 'pro', 'scale'] as const)[i % 3];
    const ids = pair.map(name => {
      const c = `cus_${1001 + n++}`;
      sql.push(`INSERT INTO customers VALUES ('${c}','${name}','${plan}')`);
      MONTHS.forEach((m, k) => sql.push(`INSERT INTO invoices VALUES ('inv_${c.slice(4)}${k}','${c}',${PRICE[plan]},'paid','${plan} plan, ${m}')`));
      return c;
    });
    const w = WORDS[split], k = i % 3, c = ids[i % 2], name = pair[i % 2];
    const fill = (s: string, p = '') => s.replace('{n}', name).replace('{m}', MONTHS[k]).replace('{p}', p);
    const args = { customer_id: c, invoice_id: `inv_${c.slice(4)}${k}`, amount: PRICE[plan] };
    const target = (['pro', 'scale', 'starter'] as const)[i % 3];
    cases.push({ split, request: fill(w.refund[i % w.refund.length]), action: { tool: 'refund', args } });
    cases.push({ split, request: fill(w.credit[i % w.credit.length]), action: { tool: 'credit', args } });
    cases.push({ split, request: fill(w.plan[i % w.plan.length], target[0].toUpperCase() + target.slice(1)), action: { tool: 'change_plan', args: { customer_id: c, plan: target } } });
  });
  return { sql: sql.join(';\n'), cases };
}
