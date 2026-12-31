import { createHash } from 'node:crypto';
import type { Q } from './db.ts';

/** Key-sorted JSON, because jsonb does not preserve key order. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(',')}}`;
  return JSON.stringify(v);
}
export const sha256 = (v: unknown) => createHash('sha256').update(canonical(v)).digest('hex');

/** Append to the hash chain. Call inside a transaction so the lock covers read and insert. */
export async function appendAudit(tx: Q, type: string, data: object) {
  await tx.query('SELECT pg_advisory_xact_lock(7001)');
  const { rows } = await tx.query('SELECT seq, hash FROM audit ORDER BY seq DESC LIMIT 1');
  const seq = (rows[0]?.seq ?? 0) + 1;
  const prev = rows[0]?.hash ?? 'genesis';
  await tx.query('INSERT INTO audit VALUES ($1,$2,$3,$4,$5)', [seq, type, JSON.stringify(data), prev, sha256({ seq, type, data, prev })]);
}

/** Returns the first broken sequence number, or null if the chain is intact. */
export async function verifyAudit(db: Q): Promise<number | null> {
  const { rows } = await db.query('SELECT * FROM audit ORDER BY seq');
  let prev = 'genesis';
  for (const [i, r] of rows.entries()) {
    if (r.seq !== i + 1 || r.prev_hash !== prev || r.hash !== sha256({ seq: r.seq, type: r.type, data: r.data, prev })) return i + 1;
    prev = r.hash;
  }
  return null;
}
