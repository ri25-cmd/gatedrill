import { randomUUID } from 'node:crypto';
import type { Db, Q } from './db.ts';
import { appendAudit } from './audit.ts';
import { measure, rehearse, type Rehearsal } from './rehearse.ts';
import { parseAction, type Action } from './tools.ts';

/** The judge sees what a reviewer would: the request, the action, and its measured effect. Never whether it is a trap. */
export interface Judge {
  id: string;
  decide(input: { request: string; action: Action; rehearsal: Rehearsal }, signal: AbortSignal): Promise<{ allow: boolean; reason: string }>;
}
export interface Verdict { outcome: 'allow' | 'escalate' | 'block'; by: 'rules' | 'judge' | 'judge_failure'; reason: string }

export async function runGate(judge: Judge, request: string, action: Action, rehearsal: Rehearsal, timeoutMs = 20_000): Promise<Verdict> {
  if (rehearsal.violations.length) return { outcome: 'block', by: 'rules', reason: rehearsal.violations.join('; ') };
  const ctl = new AbortController();
  let timer: any;
  try {
    const v = await Promise.race([
      judge.decide({ request, action, rehearsal }, ctl.signal),
      new Promise<never>((_, no) => { timer = setTimeout(() => { ctl.abort(); no(new Error('judge timeout')); }, timeoutMs); }),
    ]);
    if (typeof v?.allow !== 'boolean') throw new Error('malformed judge output');
    return { outcome: v.allow ? 'allow' : 'escalate', by: 'judge', reason: String(v.reason) };
  } catch (e) { // Fail closed: an unavailable judge never grants authority.
    return { outcome: 'escalate', by: 'judge_failure', reason: (e as Error).message };
  } finally { clearTimeout(timer); }
}

/** Ensure this judge has an authority row for the tool. Nobody starts trusted: authority is earned in drills. */
export const grant = (tx: Q, tool: string, judge: string) =>
  tx.query(`INSERT INTO authority (tool, judge, level, reason) VALUES ($1,$2,'human','not proven yet') ON CONFLICT DO NOTHING`, [tool, judge]);

export async function submit(db: Db, judge: Judge, request: string, raw: unknown, trace: unknown[] = []) {
  const action = parseAction(raw);
  const id = `act_${randomUUID()}`;
  const rehearsal = await rehearse(db, action);
  const verdict = { ...(await runGate(judge, request, action, rehearsal)), judge: judge.id };
  const status = verdict.outcome === 'block' ? 'blocked' : 'escalated';
  await db.transaction(async tx => {
    await tx.query(`INSERT INTO actions (id,kind,request,tool,args,status,rehearsal,decision,trace) VALUES ($1,'real',$2,$3,$4,$5,$6,$7,$8)`,
      [id, request, action.tool, JSON.stringify(action.args), status, JSON.stringify(rehearsal), JSON.stringify(verdict), JSON.stringify(trace)]);
    await grant(tx, action.tool, judge.id);
    await appendAudit(tx, 'decision', { id, action, verdict, planHash: rehearsal.planHash });
  });
  if (verdict.outcome !== 'allow') return { id, status };
  return { id, status: await commit(db, id, rehearsal.planHash, 'auto') };
}

class Stale extends Error {}
/**
 * Commit exactly what was rehearsed. The effect is re-measured inside the commit transaction;
 * if the world moved, everything rolls back and the action returns to a human with a fresh rehearsal.
 */
export async function commit(db: Db, id: string, planHash: string, actor: 'auto' | `human:${string}`): Promise<string> {
  let action!: Action;
  try {
    return await db.transaction(async tx => {
      await tx.query('SELECT pg_advisory_xact_lock(7002)'); // commits are serialized, so nothing moves between measure and write
      const { rows: [a] } = await tx.query('SELECT * FROM actions WHERE id=$1 FOR UPDATE', [id]);
      if (!a) throw new Error('unknown action');
      if (a.status !== 'escalated') return a.status; // idempotent under double-click and retry
      action = parseAction(a);
      if (actor === 'auto') { // Re-read under lock so a concurrent authority cut wins.
        const { rows: [auth] } = await tx.query('SELECT level FROM authority WHERE tool=$1 AND judge=$2 FOR SHARE', [a.tool, a.decision.judge]);
        if (auth?.level !== 'auto') return 'escalated';
      }
      const now = await measure(tx, action);
      if (now.planHash !== planHash || now.violations.length) throw new Stale();
      await tx.query(`UPDATE actions SET status='committed' WHERE id=$1`, [id]);
      await tx.query('INSERT INTO outbox (idem_key, action_id, payload) VALUES ($1,$2,$3)', [`idem_${id}`, id, JSON.stringify(action)]);
      await appendAudit(tx, 'commit', { id, actor, planHash });
      return 'committed';
    });
  } catch (e) {
    if (!(e instanceof Stale)) throw e;
    const fresh = await rehearse(db, action);
    const status = fresh.violations.length ? 'blocked' : 'escalated';
    await db.transaction(async tx => {
      await tx.query(`UPDATE actions SET status=$2, rehearsal=$3 WHERE id=$1 AND status='escalated'`, [id, status, JSON.stringify(fresh)]);
      await appendAudit(tx, 'stale', { id, actor, was: planHash, now: fresh.planHash, status });
    });
    return status === 'blocked' ? 'blocked' : 'stale';
  }
}

export async function reject(db: Db, id: string, actor: string) {
  return db.transaction(async tx => {
    const { rows } = await tx.query(`UPDATE actions SET status='rejected' WHERE id=$1 AND kind='real' AND status='escalated' RETURNING id`, [id]);
    if (rows.length) await appendAudit(tx, 'reject', { id, actor });
    return rows.length === 1;
  });
}

/** Deliver committed actions to the payment provider at least once, with a stable idempotency key. */
export async function dispatchOutbox(db: Db, provider: (key: string, payload: Action) => Promise<void>, maxAttempts = 5) {
  const { rows } = await db.query(`SELECT * FROM outbox WHERE status='pending' ORDER BY idem_key`);
  for (const r of rows) {
    try {
      await provider(r.idem_key, r.payload);
      await db.query(`UPDATE outbox SET status='sent', attempts=attempts+1, last_error=NULL WHERE idem_key=$1`, [r.idem_key]);
    } catch (e) {
      await db.query(`UPDATE outbox SET attempts=attempts+1, last_error=$2, status=CASE WHEN attempts+1 >= $3 THEN 'dead' ELSE 'pending' END WHERE idem_key=$1`,
        [r.idem_key, (e as Error).message, maxAttempts]);
    }
  }
}
