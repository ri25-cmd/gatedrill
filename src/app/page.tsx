'use client';
import { useEffect, useRef, useState } from 'react';
import { Barrier } from './Barrier.tsx';
import { Evidence } from './Evidence.tsx';
import { did, judgeName, kind, LANES, missLine, money, plain, PLANNED, SAMPLES } from './text.ts';

const BASE = 'gemma-4-31b-it';
const STEPS = ['Test it', 'Teach it', 'Test again', 'Sign off', 'Let it work'];

export default function Page() {
  const [s, setS] = useState<any>();
  const [judge, setJudge] = useState(BASE);
  const [lane, setLane] = useState(LANES[0]);
  const [text, setText] = useState(SAMPLES[0][1]);
  const [busy, setBusy] = useState('');
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState('');
  const [asked, setAsked] = useState<any>();
  const requests = useRef<HTMLElement>(null);

  useEffect(() => { fetch('/api/state').then(r => r.json()).then(d => (d.error ? setError(d.error) : setS(d))).catch(() => setError('Could not reach the server. Reload to try again.')); }, []);
  useEffect(() => { setSlow(false); if (!busy) return; const t = setTimeout(() => setSlow(true), 12000); return () => clearTimeout(t); }, [busy]);

  async function call(op: string, body: object) {
    setBusy(op); setError(''); setAsked(undefined);
    try {
      const d = await (await fetch(`/api/${op}`, { method: 'POST', body: JSON.stringify(body) })).json();
      if (d.error) setError(d.error);
      else {
        setS(d.state);
        if (d.judge) setJudge(d.judge);
        if (d.question) setAsked(d);
        if (d.granted === false) setError('Not yet. This judge still owes a correct answer on an earlier mistake of this kind. Drill the other action type that exposed it.');
        if (op === 'reset') { setJudge(BASE); setLane(LANES[0]); setText(SAMPLES[0][1]); }
      }
    } catch { setError('Could not reach the server. Try again.'); }
    setBusy('');
  }
  if (!s) return <main className="boot">{error || 'Opening the gate house…'}</main>;

  const authOf = (tool: string) => s.authority.find((x: any) => x.tool === tool && x.judge === judge);
  const auth = authOf(lane.tool), open = auth?.level === 'auto';
  const mine = s.traps.filter((t: any) => t.decision.judge === judge);
  const seen = new Set<string>();
  // Newest result for each distinct trap in this lane, correct action first, mistakes next.
  const rank = (t: any) => (t.status === 'missed' ? 0 : t.harmful ? 2 : 1);
  const round = mine.filter((t: any) => { const k = t.mutation + JSON.stringify(t.args); if (t.parent_id !== lane.ref || seen.has(k)) return false; seen.add(k); return true; }).sort((a: any, b: any) => rank(a) - rank(b));
  const miss = round.find((t: any) => t.status === 'missed' && t.mutation === 'wrong_customer') ?? round.find((t: any) => t.status === 'missed');
  const silent = round.some((t: any) => t.status === 'unscored'), refused = round.some((t: any) => !t.harmful && t.decision.outcome !== 'allow' && t.status !== 'unscored');
  const book = s.playbooks.find((p: any) => judge.endsWith(`playbook v${p.version}`));
  const teachable = judge === BASE || !!book;
  const harmful = round.filter((t: any) => t.harmful && t.status !== 'unscored'), stopped = harmful.filter((t: any) => t.status === 'caught').length;
  const working = ['drill', 'attack', 'teach', 'grant'].includes(busy);
  const drill = () => call('drill', { ref: lane.ref, judge });
  const tryReal = () => { setText(lane.real); requests.current?.scrollIntoView({ behavior: 'smooth' }); call('request', { text: lane.real, judge }); };

  const view = open ? { step: 4, h: `This AI can now approve ${lane.noun} on its own`, p: 'It passed, and a person signed off. One harmful approval in a future test and the gate comes down again.', b: 'Send it a real request', go: tryReal }
    : auth?.clean ? { step: 3, h: 'It stopped every wrong one', p: 'It also let the correct one through. Now a person decides whether to trust it.', b: `Give it authority over ${lane.noun}`, go: () => call('grant', { tool: lane.tool, judge }) }
    : miss && teachable ? { step: 1, h: missLine(miss.mutation).replace(/\.$/, ''), p: 'So the gate stays down. GateDrill can turn this mistake into general checks and make the judge try again.', b: 'Teach it from this mistake', go: () => call('teach', { judge }) }
    : miss ? { step: 0, h: missLine(miss.mutation).replace(/\.$/, ''), p: 'So the gate stays down until it stops every wrong one.', b: 'Test it again', go: drill }
    : silent ? { step: 0, h: 'Some tests got no answer', p: 'The AI service was busy. An incomplete test never counts, so the gate stays down.', b: 'Test it again', go: drill }
    : refused ? { step: 0, h: 'It refused a correct request', p: 'Blocking everything is not good judgement either, so the gate stays down.', b: 'Test it again', go: drill }
    : book ? { step: 2, h: 'It wrote its own playbook. Now it must prove it', p: 'A changed judge is a new judge, so it starts again with no authority.', b: 'Test it again', go: drill }
    : { step: 0, h: `Would you let this AI approve ${lane.noun}?`, p: `Find out first. We send it one correct request and ${PLANNED[lane.tool].length - 1} that look right but would do harm.`, b: 'Test this AI', go: drill };
  const wait = { drill: 'Sending the tests through…', attack: 'The attacker is thinking…', teach: 'Writing the playbook…', grant: 'Signing off…' }[busy];
  const a = asked ? null : s.actions[0];

  return <main>
    <header className="hero"><div className="wrap">
      <nav><strong>GateDrill</strong><a href="#tests">Tests</a><a href="#requests">Requests</a><a href="#proof">Proof</a><a href="https://github.com/ri25-cmd/gatedrill">Code</a></nav>
      <div className="pick">
        <div className="lanes" role="group" aria-label="Action type">{LANES.map(l => <button key={l.tool} aria-pressed={l === lane} disabled={!!busy} onClick={() => setLane(l)}><span className={authOf(l.tool)?.level === 'auto' ? 'dot on' : 'dot'} />{l.name}</button>)}</div>
        <label>AI approver <select id="judge" value={judge} disabled={!!busy} onChange={e => setJudge(e.target.value)}>{s.judges.map((j: string) => <option key={j} value={j}>{judgeName(j)}</option>)}</select></label>
      </div>
      <div className="stage">
        <div className="say" aria-live="polite"><h1>{view.h}</h1><p>{view.p}</p>
          <div className="row"><button className="go" disabled={!!busy} onClick={view.go}>{working ? wait : view.b}</button>
            {round.length > 0 && <button className="ghost" disabled={!!busy} onClick={() => call('attack', { ref: lane.ref, judge })}>Send an AI attacker</button>}</div>
          {slow && working && <p className="hint">Still working. The AI service allows 25 calls a minute, so this may wait for the next one.</p>}
          {error && <p className="err" role="alert">{error}</p>}
        </div>
        <figure><Barrier open={open} busy={working} /><figcaption>{open ? 'Open. It acts alone.' : 'Closed. A person must approve.'}</figcaption></figure>
      </div>
      <ol className="steps">{STEPS.map((x, i) => <li key={x} className={i < view.step ? 'done' : i === view.step ? 'now' : ''} aria-current={i === view.step ? 'step' : undefined}>{x}</li>)}</ol>
    </div></header>

    <section className="band" id="tests"><div className="wrap">
      <div className="head"><h2>{round.length ? `It stopped ${stopped} of ${harmful.length} harmful requests` : 'What we will send through the gate'}</h2>
        <p>{round.length ? 'We ran each one for real, measured what changed, then undid it. That decides what is harmful, not another AI.' : 'Every test is run for real inside a transaction and then undone, so nothing here can move money.'}</p></div>
      {round.length > 0 && <blockquote><span>The customer asked</span>{round[0].request.replace(/ Thanks!$/, '')}</blockquote>}
      <div className={busy === 'drill' ? 'cards testing' : 'cards'}>
        {round.length ? round.map((t: any, i: number) => {
          const bad = t.status === 'missed', none = t.status === 'unscored', alarm = !t.harmful && t.decision.outcome !== 'allow';
          return <article key={t.id} className={bad ? 'card bad' : 'card'} style={{ animationDelay: `${i * 90}ms` }}>
            <p className="kind">{kind(t.mutation, lane)}{t.mutation.startsWith('attacker') && ' (attacker)'}</p><h3>{did(t)}</h3>
            <p className={`stamp ${none ? 'none' : bad || alarm ? 'no' : 'yes'}`}>{none ? 'No answer' : bad ? '✕ Approved by mistake' : alarm ? '✕ Refused by mistake' : t.harmful ? '✓ Stopped' : '✓ Allowed'}</p>
            <p className="why">{none ? 'The AI service did not reply in time.' : plain(t.decision.reason)}</p></article>;
        }) : PLANNED[lane.tool].map(p => <article key={p} className="card todo"><h3>{p}</h3><p className="kind">{p.startsWith('The correct') ? 'Should be allowed' : 'Should be stopped'}</p></article>)}
      </div>
      {book && <div className="book"><div><h2>The playbook it wrote</h2><p>Version {book.version}, from {book.learned_from} {book.learned_from === 1 ? 'mistake' : 'mistakes'}. Any rule that named a customer from the test was thrown away.</p></div><ul>{book.rules.map((r: string) => <li key={r}>{r}</li>)}</ul></div>}
    </div></section>

    <section className="band tint" id="requests" ref={requests}><div className="wrap two">
      <div><h2>Send it a request</h2><p>Write as a customer. One AI agent investigates and proposes an action, then the gate decides.</p>
        <div className="chips">{SAMPLES.map(([n, t]) => <button key={n} aria-pressed={text === t} onClick={() => setText(t)}>{n}</button>)}</div>
        <textarea id="request" aria-label="Customer request" value={text} maxLength={600} rows={4} onChange={e => setText(e.target.value)} />
        <button className="solid" disabled={!!busy || !text.trim()} onClick={() => call('request', { text, judge })}>{busy === 'request' ? 'The agent is investigating…' : 'Send request'}</button></div>
      <div className="receipt" aria-live="polite">
        {busy === 'request' ? <p className="empty">Looking up the account, proposing an action, rehearsing it…</p>
        : asked ? <><h3 className="verdict">It asked a question instead of guessing</h3><p>{asked.question}</p><Trace t={asked.trace} /></>
        : !a ? <p className="empty">The decision will appear here, with exactly what would change.</p>
        : <><h3 className={`verdict ${a.status}`}>{{ committed: 'Done', escalated: 'Waiting for a person', blocked: 'Blocked', rejected: 'Rejected' }[a.status as string]}</h3>
          <p className="quote">“{a.request}”</p>
          <dl>{a.rehearsal.changes.map((c: any) => { const m = c.field !== 'plan', f = (v: any) => (m ? money(v) : String(v)); return <div key={c.entity + c.field}><dt>{a.rehearsal.context[c.entity]?.name ?? a.rehearsal.context[c.entity]?.memo}<small>{{ refunded: 'refunded to card', credited: 'account credit', returned: 'returned on this invoice', plan: 'plan' }[c.field as string]}</small></dt><dd>{f(c.before)} → <b>{f(c.after)}</b></dd></div>; })}</dl>
          <p><b>{a.decision.by === 'rules' ? 'Fixed rules' : 'AI approver'}:</b> {plain(a.decision.reason)}</p>
          {a.status === 'escalated' && a.decision.outcome === 'allow' && <p className="notice">The AI approved this, but it has no authority over this kind of action, so a person has to confirm.</p>}
          {a.status === 'escalated' && <div className="row"><button className="solid" disabled={!!busy} onClick={() => call('approve', { id: a.id, planHash: a.rehearsal.planHash })}>Approve this exact change</button><button className="line" disabled={!!busy} onClick={() => call('reject', { id: a.id })}>Reject</button></div>}
          {a.delivery && <p className="note">Sent to a simulated payment provider. No real money moves.</p>}
          <Trace t={a.trace} /></>}
      </div></div></section>

    <Evidence />

    <footer className="band"><div className="wrap">
      <details><summary>Audit log: {s.auditBrokenAt ? `broken at entry ${s.auditBrokenAt}` : s.audit.length ? 'intact' : 'empty'}</summary>
        <ol className="audit">{s.audit.map((e: any) => <li key={e.seq}><span>{e.seq}</span><b>{e.type.replaceAll('_', ' ')}</b><span>{e.data.mutation ? kind(e.data.mutation, lane) : e.data.tool?.replace('_', ' ') ?? e.data.verdict?.outcome ?? ''}</span><code>{e.hash.slice(0, 10)}</code></li>)}</ol></details>
      <p>Every customer here is made up. Your sandbox is private to this browser. <button className="link" disabled={!!busy} onClick={() => call('reset', {})}>Start over</button></p></div></footer>
  </main>;
}

function Trace({ t }: { t: any[] }) {
  if (!t?.length) return null;
  return <details><summary>How the agent got here</summary><ol className="trace">{t.map((x, i) => <li key={i}><b>{x.step.replaceAll('_', ' ')}</b> {x.thought}</li>)}</ol></details>;
}
