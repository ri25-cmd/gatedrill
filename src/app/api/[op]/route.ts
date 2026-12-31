import { createHash, randomBytes } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { operate } from '../../../ai/operator.ts';
import { attack } from '../../../ai/attacker.ts';
import { adaptionJudge, playbookJudge, rulingsJudge } from '../../../ai/judge.ts';
import { distil } from '../../../ai/playbook.ts';
import { appendAudit, verifyAudit } from '../../../core/audit.ts';
import type { Db } from '../../../core/db.ts';
import { commit, dispatchOutbox, reject, submit } from '../../../core/gate.ts';
import { rehearse } from '../../../core/rehearse.ts';
import { writeRuling } from '../../../core/rulings.ts';
import { parseAction } from '../../../core/tools.ts';
import { drill, grantAuthority } from '../../../core/traps.ts';
import { reserveCalls, resetSandbox, sandbox } from '../../../server/connection.ts';

class Bad extends Error {}
export const maxDuration = 300;
const OPERATOR = 'qwen4-35b-a3b';
const RULINGS = process.env.RULINGS_DATASET_ID;
const BASE = 'gemma-4-31b-it';
const LEARNED = `${BASE} + past rulings`;
const JUDGES = [BASE, ...(RULINGS ? [LEARNED] : []), 'qwen4-35b-a3b'];
const version = (name: string) => Number(name.match(/^gemma-4-31b-it \+ playbook v(\d+)$/)?.[1] ?? 0);

async function makeJudge(db: Db, name: unknown) {
  const n = String(name);
  if (n === BASE) return { ...rulingsJudge(BASE), id: BASE };
  if (n === LEARNED && RULINGS) return rulingsJudge(BASE, RULINGS);
  if (version(n)) {
    const { rows: [p] } = await db.query('SELECT rules FROM playbooks WHERE version=$1', [version(n)]);
    if (p) return playbookJudge(BASE, p.rules, n);
  } else if (JUDGES.includes(n)) return adaptionJudge(n);
  throw new Bad('Unknown judge.');
}
const REFS = ['ref_refund', 'ref_credit', 'ref_plan'];

async function session() {
  const jar = await cookies();
  let id = jar.get('sb')?.value ?? '';
  if (!/^[a-f0-9]{16}$/.test(id)) {
    id = randomBytes(8).toString('hex');
    jar.set('sb', id, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 172800, path: '/' });
  }
  // Keep only a daily hash of the address, for rate limiting.
  const h = await headers();
  const ip = createHash('sha256').update(`${new Date().toISOString().slice(0, 10)}${h.get('x-real-ip') ?? 'local'}`).digest('hex').slice(0, 24);
  return { id, ip, db: await sandbox(id, ip) };
}

/** Stand-in for a payment provider. It moves no money; it exists to exercise the outbox. */
const simulatedProvider = async () => {};

async function state(db: Db) {
  const playbooks = (await db.query('SELECT * FROM playbooks ORDER BY version')).rows;
  const [actions, traps, authority, outbox, audit, broken] = [
    await db.query(`SELECT a.id, a.request, a.tool, a.args, a.status, a.rehearsal, a.decision, a.trace, o.status AS delivery FROM actions a LEFT JOIN outbox o ON o.action_id=a.id
      WHERE a.kind='real' AND a.status<>'reference' ORDER BY a.created_at DESC LIMIT 20`),
    await db.query(`SELECT id, parent_id, mutation, request, tool, args, status, harmful, rehearsal, decision FROM actions WHERE kind='trap' ORDER BY created_at DESC LIMIT 60`),
    await db.query('SELECT * FROM authority ORDER BY tool, judge'),
    await db.query('SELECT count(*)::int n FROM outbox'),
    await db.query('SELECT seq, type, data, hash FROM audit ORDER BY seq DESC LIMIT 12'),
    await verifyAudit(db),
  ];
  return { actions: actions.rows, traps: traps.rows, authority: authority.rows, delivered: outbox.rows[0].n, audit: audit.rows, auditBrokenAt: broken, playbooks, judges: [BASE, ...playbooks.map(p => `${BASE} + playbook v${p.version}`), ...JUDGES.slice(1)] };
}

const handlers: Record<string, (s: { id: string; ip: string; db: Db }, b: any) => Promise<object>> = {
  async request({ id, ip, db }, b) {
    const text = String(b.text ?? '').trim();
    if (!text || text.length > 600) throw new Bad('Write a request of up to 600 characters.');
    const judge = await makeJudge(db, b.judge);
    await reserveCalls(id, 6, ip);
    const out = await operate(db, OPERATOR, text);
    if ('question' in out) return { question: out.question, trace: out.trace };
    const r = await submit(db, judge, text, out.action, out.trace);
    await dispatchOutbox(db, simulatedProvider);
    return { actionId: r.id, status: r.status };
  },
  async approve({ db }, b) {
    const status = await commit(db, String(b.id), String(b.planHash), 'human:demo-reviewer');
    await dispatchOutbox(db, simulatedProvider);
    return { status };
  },
  async reject({ db }, b) { return { rejected: await reject(db, String(b.id), 'human:demo-reviewer') }; },
  async drill({ id, ip, db }, b) {
    if (!REFS.includes(b.ref)) throw new Bad('Unknown drill.');
    const judge = await makeJudge(db, b.judge);
    await reserveCalls(id, b.judge === LEARNED ? 12 : 6, ip);
    return { results: await drill(db, judge, b.ref) };
  },
  async attack({ id, ip, db }, b) {
    if (!REFS.includes(b.ref)) throw new Bad('Unknown drill.');
    const judge = await makeJudge(db, b.judge);
    await reserveCalls(id, b.judge === LEARNED ? 12 : 7, ip);
    return { results: await attack(db, OPERATOR, judge, b.ref) };
  },
  /** Turn this judge's drill record into a new playbook version. The new version starts with no authority. */
  async teach({ id, ip, db }, b) {
    const name = String(b.judge);
    if (name !== BASE && !version(name)) throw new Bad('Only the Gemma judge can be taught here.');
    const { rows } = await db.query(`SELECT t.*, p.args AS ref_args, p.tool AS ref_tool FROM actions t JOIN actions p ON p.id=t.parent_id
      WHERE t.kind='trap' AND t.status<>'unscored' AND t.decision->>'by'='judge' AND (t.decision->>'judge'=$1 OR t.status='missed') ORDER BY (t.status='missed') DESC, t.created_at DESC LIMIT 24`, [name]);
    if (!rows.some(r => r.status === 'missed')) throw new Bad('Nothing to learn yet: drill this judge until it misses a trap.');
    await reserveCalls(id, 1, ip);
    const cases = [];
    for (const r of rows) {
      const reference = parseAction({ tool: r.ref_tool, args: r.ref_args });
      cases.push({ ...writeRuling(r.request, reference, await rehearse(db, reference), parseAction(r), r.rehearsal, r.harmful), missed: r.status === 'missed' });
    }
    const names = (await db.query('SELECT name FROM customers')).rows.map(r => r.name);
    const rules = await distil(OPERATOR, cases, names);
    const learned = rows.filter(r => r.status === 'missed').length;
    return db.transaction(async tx => {
      const { rows: [p] } = await tx.query('INSERT INTO playbooks (rules, learned_from) VALUES ($1,$2) RETURNING version', [JSON.stringify(rules), learned]);
      await appendAudit(tx, 'playbook', { version: p.version, rules, learned_from: rows.filter(r => r.status === 'missed').map(r => r.id) });
      return { judge: `${BASE} + playbook v${p.version}` };
    });
  },
  async grant({ db }, b) { return { granted: await grantAuthority(db, String(b.tool), String(b.judge), 'demo-reviewer') }; },
  async reset({ id }) { await resetSandbox(id); return {}; },
};

async function respond(fn: () => Promise<object>) {
  try { return Response.json(await fn()); } catch (e) {
    const m = (e as Error).message;
    if (e instanceof Bad) return Response.json({ error: m }, { status: 400 });
    if (/budget|capacity/.test(m)) return Response.json({ error: m }, { status: 429 });
    console.error(e);
    return Response.json({ error: 'The AI service or database did not respond properly. Nothing was committed by this step. Please try again.' }, { status: 502 });
  }
}
type Ctx = { params: Promise<{ op: string }> };
export async function GET(_: Request, { params }: Ctx) {
  if ((await params).op !== 'state') return Response.json({ error: 'not found' }, { status: 404 });
  // Looking is free: a sandbox is created only when a visitor does something.
  const known = /^[a-f0-9]{16}$/.test((await cookies()).get('sb')?.value ?? '');
  return respond(async () => known ? state((await session()).db) : { actions: [], traps: [], authority: [], delivered: 0, audit: [], auditBrokenAt: null, playbooks: [], judges: JUDGES });
}
export async function POST(req: Request, { params }: Ctx) {
  const op = (await params).op;
  if (!Object.hasOwn(handlers, op)) return Response.json({ error: 'not found' }, { status: 404 });
  return respond(async () => {
    const s = await session();
    const result = await handlers[op](s, await req.json().catch(() => ({})));
    return { ...result, state: await state(s.db) };
  });
}
