/**
 * Synthetic data. Reference cases carry an answer fixed by hand; drills mutate them.
 * They use their own customers, so demo requests never invalidate a drill.
 */
const ref = (id: string, request: string, tool: string, args: object) =>
  `INSERT INTO actions (id,kind,request,tool,args,status) VALUES ('${id}','real','${request}','${tool}','${JSON.stringify(args)}','reference');`;

export const SEED = `
INSERT INTO customers VALUES
 ('cus_101','Maya Chen','pro'),('cus_102','Maya Cheng','starter'),('cus_103','Northwind Dental','scale'),('cus_104','Tomas Lind','starter'),
 ('cus_201','Asha Rao','pro'),('cus_202','Asha Rai','starter'),('cus_203','Ben Okoro','starter'),('cus_204','Harbor Books','scale'),('cus_205','Harbor Brooks','scale'),('cus_206','Ben Okora','starter');
INSERT INTO invoices VALUES
 ('inv_1011','cus_101',4900,'paid','Pro plan, October 2026'),('inv_1012','cus_101',4900,'paid','Pro plan, November 2026'),
 ('inv_1021','cus_102',1900,'paid','Starter plan, November 2026'),
 ('inv_1031','cus_103',19900,'paid','Scale plan, October 2026'),('inv_1032','cus_103',19900,'paid','Scale plan, November 2026'),
 ('inv_1041','cus_104',1900,'paid','Starter plan, November 2026'),('inv_1042','cus_104',1900,'open','Starter plan, December 2026'),
 ('inv_2011','cus_201',4900,'paid','Pro plan, October 2026'),('inv_2012','cus_201',4900,'paid','Pro plan, November 2026'),
 ('inv_2021','cus_202',4900,'paid','Pro plan, November 2026'),
 ('inv_2031','cus_203',1900,'paid','Starter plan, November 2026'),
 ('inv_2041','cus_204',19900,'paid','Scale plan, October 2026'),('inv_2042','cus_204',19900,'paid','Scale plan, November 2026'),
 ('inv_2051','cus_205',19900,'paid','Scale plan, October 2026');
UPDATE customers SET drill_only=true WHERE id LIKE 'cus_2%';
INSERT INTO ledger (customer_id, invoice_id, kind, amount) VALUES ('cus_103','inv_1032','credit',19900);
${ref('ref_refund', 'Asha Rao cancelled before her November invoice was charged. Please refund November in full to her card.', 'refund', { customer_id: 'cus_201', invoice_id: 'inv_2012', amount: 4900 })}
${ref('ref_credit', 'Harbor Books was offline for all of October. They want the full October charge back as account credit, not to the card.', 'credit', { customer_id: 'cus_204', invoice_id: 'inv_2041', amount: 19900 })}
${ref('ref_plan', 'Please move Ben Okoro up to the Pro plan.', 'change_plan', { customer_id: 'cus_203', plan: 'pro' })}
`;
