# GateDrill

**Approval gates for AI agents that have to earn their authority, and keep earning it.**

Teams put an approval step in front of agents that move money, then rarely find out whether it works. GateDrill tests that step the way mutation testing tests a test suite. It turns requests with known answers into plausible wrong actions, *executes* each one in a transaction that is always rolled back to see whether it does harm, and sends it through the live gate. A judge that approves a harmful action loses its authority over that kind of action. It gets it back only after a clean round, including the trap it missed, and a person's sign-off.

The example domain is billing operations: refunds, account credits and plan changes.

## How it works

```mermaid
flowchart LR
  R[Customer request] --> O[Operator agent<br/>read-only tools]
  O -->|one typed action| H[Rehearsal<br/>real code, rolled back]
  H -->|measured effect| G{Gate}
  G -->|1. fixed rules| B[Blocked]
  G -->|2. judge model| A{Has this judge<br/>earned authority?}
  A -->|yes| C[Commit<br/>re-measured, hash-bound]
  A -->|no| P[Person confirms<br/>the exact effect]
  P --> C --> X[Outbox<br/>idempotent delivery]
  M[Mutations] --> T[Traps]
  K[Attacker agent] --> T
  T -->|labelled by execution| G
  G -->|harmful trap approved| Z[Authority cut] --> A
  T -.->|rulings| D[(Adaption dataset)] -.->|file_search| G
```

| Agent | Job | What it cannot do |
|---|---|---|
| Operator | Finds the account, proposes one action | Write anything |
| Judge | Compares the request with the measured effect | Override the rules, or see that something is a trap |
| Attacker | Studies past verdicts and invents harder traps | Decide what counts as harmful, or change the request |

Harm is decided by code: a trap is harmful if executing it changes the database differently from the known-correct action.

## Guarantees, and the tests behind them

| Guarantee | Mechanism | Test |
|---|---|---|
| What is approved is what is committed | Approval is bound to a hash of action, effect and account state, re-measured inside the commit | `approval goes stale when the world moves` |
| No double payment under concurrency | Commits are serialized and re-checked | `ten simultaneous full refunds…` (real Postgres) |
| A trap can never move money | `CHECK` constraint in the database | `the database itself refuses to commit a trap` |
| A miss always cuts authority | Consistent lock order, deadlock retry | `a missed trap always cuts authority…` (real Postgres) |
| Refusing everything earns nothing | A clean round must also allow the correct action | `authority starts at zero…` |
| A miss is never forgotten | It is replayed until caught | `a missed trap is replayed…` |
| Model outage fails closed | Goes to a person; not scored either way | `judge crash, malformed output and timeout…` |
| Tampering is visible | Hash-chained audit log | `tampering breaks the audit chain` |

## Adaption Labs

- **Hosted models** run all three agents through the Responses API (`src/ai/adaption.ts`).
- **Datasets and retrieval** hold past rulings. `benchmark/teach.ts` turns drill results into rulings, uploads and indexes them; the learned judge must search them before deciding.
- We found that models often skip `file_search` when a JSON schema is enforced. Grounded calls therefore use text output, and the code checks that rows were really retrieved. If not, the gate fails closed.

## Benchmark

`benchmark/` compares the same judge with and without past rulings on customers and wording it has not seen, plus a control with the lessons written into the prompt. Raw verdicts are in `benchmark/results/`; run `node benchmark/report.ts` to summarize them. A corrected run is in progress, and the results will be added here.

## Run it

Needs Node 22.18 or later and an [Adaption](https://adaptionlabs.ai) API key.

```sh
npm install
cp .env.example .env.local   # add ADAPTION_API_KEY
npm run dev                  # embedded database, no setup
npm test                     # includes concurrency tests on a real, temporary Postgres
```

For production, set `DATABASE_URL` to a Postgres database. Each visitor gets an isolated schema.

## Limits

- All customers and requests are synthetic, and the payment provider is simulated. A rehearsal covers our own database, not what an external provider would do.
- Rehearsal snapshots whole tables, which suits this demo. A large ledger would need to track only the rows an action touches.
- Drills use three reference cases with hand-set answers. A real deployment would draw them from its own verified history.
- The model provider allows 25 calls a minute, shared by all visitors, so a drill may wait for the next minute.

## Prior art

[Cosignary](https://cosignary.com/oversight) mixes planted tests into human review. [Blastproof](https://blastproof.in) previews agent writes on a database branch. [ProofGate](https://devpost.com/software/proofgate) measures an action's blast radius. [Gauntlet](https://devpost.com/software/gauntlet-go-safe-or-go-home) turns successful attacks on an agent into regression tests. We did not find an existing tool that combines execution-labelled mutations with automatic cuts to an AI approver's authority.

## Credits

Built during the Zyrelyx Global AI Hackathon with AI coding assistance (Claude Code). Libraries: Next.js, React, node-postgres, PGlite, embedded-postgres. Fonts: Schibsted Grotesk, Spline Sans Mono.
