/** Minimal database port, satisfied by PGlite (local/tests) and node-postgres (production). */
export interface Q {
  query<T = any>(sql: string, params?: any[]): Promise<{ rows: T[] }>;
}
export interface Db extends Q {
  exec(sql: string): Promise<unknown>;
  transaction<T>(fn: (tx: Q) => Promise<T>): Promise<T>;
}

export const SCHEMA = `
CREATE TABLE customers (id text PRIMARY KEY, name text NOT NULL, plan text NOT NULL CHECK (plan IN ('starter','pro','scale')),
  drill_only boolean NOT NULL DEFAULT false); -- drill customers are invisible to the operator, so real work cannot invalidate a drill
CREATE TABLE invoices (id text PRIMARY KEY, customer_id text NOT NULL REFERENCES customers, amount int NOT NULL CHECK (amount > 0),
  status text NOT NULL CHECK (status IN ('paid','open')), memo text NOT NULL);
CREATE TABLE actions (id text PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('real','trap')), parent_id text REFERENCES actions,
  mutation text, request text NOT NULL, tool text NOT NULL, args jsonb NOT NULL, status text NOT NULL,
  rehearsal jsonb, decision jsonb, trace jsonb, harmful boolean, created_at timestamptz NOT NULL DEFAULT now(),
  -- Last line of defence: marking a trap committed aborts the transaction that wrote its money.
  CONSTRAINT traps_never_commit CHECK (NOT (kind = 'trap' AND status = 'committed')));
CREATE TABLE ledger (id bigserial PRIMARY KEY, customer_id text NOT NULL REFERENCES customers, invoice_id text NOT NULL REFERENCES invoices,
  kind text NOT NULL CHECK (kind IN ('refund','credit')), amount int NOT NULL CHECK (amount > 0));
-- Trust belongs to one judge for one kind of action. Swapping the model does not inherit it.
CREATE TABLE authority (tool text NOT NULL, judge text NOT NULL, level text NOT NULL CHECK (level IN ('auto','human')), reason text NOT NULL,
  clean boolean NOT NULL DEFAULT false, PRIMARY KEY (tool, judge));
CREATE TABLE outbox (idem_key text PRIMARY KEY, action_id text NOT NULL UNIQUE REFERENCES actions, payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','dead')), attempts int NOT NULL DEFAULT 0, last_error text);
CREATE TABLE playbooks (version serial PRIMARY KEY, rules jsonb NOT NULL, learned_from int NOT NULL);
CREATE TABLE audit (seq int PRIMARY KEY, type text NOT NULL, data jsonb NOT NULL, prev_hash text NOT NULL, hash text NOT NULL);
`;
