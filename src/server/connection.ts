import { SCHEMA, type Db, type Q } from '../core/db.ts';
import { SEED } from './seed.ts';

const g = globalThis as unknown as { __base?: Promise<Db> };
const BOOT = `CREATE TABLE IF NOT EXISTS public.sandboxes (id text PRIMARY KEY, last_seen timestamptz NOT NULL DEFAULT now(), calls int NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS public.ip_usage (day date NOT NULL, ip text NOT NULL, sandboxes int NOT NULL DEFAULT 0, calls int NOT NULL DEFAULT 0, PRIMARY KEY (day, ip));
CREATE TABLE IF NOT EXISTS public.model_minutes (minute bigint PRIMARY KEY, calls int NOT NULL);
CREATE TABLE IF NOT EXISTS public.model_usage (day date PRIMARY KEY, calls int NOT NULL);`;

async function connect(): Promise<Db> {
  let db: Db;
  if (process.env.DATABASE_URL) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
    pool.on('error', e => console.error('idle connection dropped:', e.message)); // Neon suspends when idle; without this Node would exit
    db = {
      query: (s, p) => pool.query(s, p) as any,
      exec: s => pool.query(s),
      async transaction(fn) {
        for (let attempt = 0; ; attempt++) try { return await once(fn); } catch (e: any) {
          if (!['40P01', '40001'].includes(e.code) || attempt >= 3) throw e; // deadlock or serialization failure: nothing was written
        }
      },
    };
    async function once<T>(fn: (tx: Q) => Promise<T>): Promise<T> {
        const c = await pool.connect();
        try {
          await c.query('BEGIN');
          const out = await fn(c as unknown as Q);
          await c.query('COMMIT');
          return out;
        } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
    }
  } else {
    if (process.env.VERCEL) throw new Error('DATABASE_URL is required in production');
    const { PGlite } = await import('@electric-sql/pglite');
    db = new PGlite('.pglite') as unknown as Db;
  }
  await db.exec(BOOT);
  return db;
}
export const base = () => (g.__base ??= connect().catch(e => { g.__base = undefined; throw e; }));

/** Every visitor gets an isolated Postgres schema, so one person's demo cannot disturb another's. */
export async function sandbox(id: string, ip = 'local'): Promise<Db> {
  if (!/^[a-f0-9]{16}$/.test(id)) throw new Error('bad sandbox id');
  const root = await base();
  const scoped: Db = {
    transaction: fn => root.transaction(async tx => { await tx.query(`SET LOCAL search_path TO sb_${id}`); return fn(tx); }),
    query: (s, p) => scoped.transaction(tx => tx.query(s, p)),
    exec: () => { throw new Error('exec is not available in a sandbox'); },
  };
  const { rows } = await root.query('SELECT 1 FROM public.sandboxes WHERE id=$1', [id]);
  if (!rows.length) await create(root, id, ip);
  return scoped;
}

async function create(root: Db, id: string, ip: string) {
  const quota = await root.query(`INSERT INTO public.ip_usage (day, ip, sandboxes) VALUES (current_date, $1, 1) ON CONFLICT (day, ip) DO UPDATE SET sandboxes=ip_usage.sandboxes+1 RETURNING sandboxes`, [ip]);
  if (quota.rows[0].sandboxes > 40) throw new Error('This network has reached its demo capacity for today.');
  // Expire idle sandboxes, and make room by evicting the least recently used, never by refusing a visitor.
  const old = await root.query(`DELETE FROM public.sandboxes WHERE last_seen < now() - interval '2 days'
    OR id IN (SELECT id FROM public.sandboxes ORDER BY last_seen DESC OFFSET 300) RETURNING id`);
  for (const r of old.rows) await root.exec(`DROP SCHEMA IF EXISTS sb_${r.id} CASCADE`);
  await root.transaction(async tx => {
    await tx.query('SELECT pg_advisory_xact_lock(7003)');
    if ((await tx.query('SELECT 1 FROM public.sandboxes WHERE id=$1', [id])).rows.length) return;
    await tx.query(`CREATE SCHEMA sb_${id}`);
    await tx.query(`SET LOCAL search_path TO sb_${id}`);
    for (const s of (SCHEMA + SEED).replace(/--.*$/gm, '').split(';').map(x => x.trim()).filter(Boolean)) await tx.query(s);
    await tx.query('INSERT INTO public.sandboxes (id) VALUES ($1)', [id]);
  });
}

/** Reserve model calls before spending them. Limits are per visitor and per day across everyone. */
export async function reserveCalls(id: string, n: number, ip = 'local') {
  await (await base()).transaction(async tx => {
    const s = await tx.query('UPDATE public.sandboxes SET calls=calls+$2, last_seen=now() WHERE id=$1 AND calls+$2 <= 200 RETURNING calls', [id, n]);
    if (!s.rows.length) throw new Error('This demo session has used its AI budget. Reset does not refill it.');
    const net = await tx.query(`INSERT INTO public.ip_usage (day, ip, calls) VALUES (current_date, $1, $2) ON CONFLICT (day, ip) DO UPDATE SET calls=ip_usage.calls+$2 RETURNING calls`, [ip, n]);
    if (net.rows[0].calls > 600) throw new Error('This network has used its AI budget for today.');
    const d = await tx.query(`INSERT INTO public.model_usage VALUES (current_date, $1) ON CONFLICT (day) DO UPDATE SET calls=model_usage.calls+$1 RETURNING calls`, [n]);
    if (d.rows[0].calls > Number(process.env.DAILY_CALL_LIMIT ?? 4000)) throw new Error('The public demo has reached today\'s AI budget.');
  });
  await takeSlots(n);
}

/** The model provider allows 25 calls per clock minute across all visitors, so wait here for room instead of failing mid-drill. */
async function takeSlots(n: number) {
  const root = await base();
  for (const end = Date.now() + 130_000; ;) {
    const minute = Math.floor(Date.now() / 60_000);
    const { rows } = await root.query(`INSERT INTO public.model_minutes VALUES ($1,$2) ON CONFLICT (minute) DO UPDATE SET calls=model_minutes.calls+$2 WHERE model_minutes.calls+$2 <= 24 RETURNING calls`, [minute, n]);
    if (rows.length) return;
    const wait = (minute + 1) * 60_000 - Date.now() + 200;
    if (Date.now() + wait > end) throw new Error('The demo is at capacity right now. Please try again in a minute.');
    await new Promise(r => setTimeout(r, wait));
  }
}

export async function resetSandbox(id: string) {
  const db = await sandbox(id);
  await db.transaction(async tx => {
    await tx.query('TRUNCATE playbooks, outbox, ledger, authority, audit, actions, invoices, customers RESTART IDENTITY');
    for (const s of SEED.split(';').map(x => x.trim()).filter(Boolean)) await tx.query(s);
  });
}
