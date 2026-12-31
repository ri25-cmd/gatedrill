# Devpost entry

**Name:** GateDrill
**Tagline:** Approval gates for AI agents that have to earn their authority, and keep earning it.
**Live:** https://gatedrill.vercel.app
**Code:** https://github.com/ri25-cmd/gatedrill
**Built with:** typescript, next.js, react, node.js, postgresql, neon, vercel, adaption-labs, gemma, qwen, pglite

## Inspiration
Teams add an approval step before an AI agent can move money, then rarely learn whether that step works. In a controlled study by Anthropic, only 143 of 1,053 paid testers caught a planted dangerous command, while an automated classifier blocked 89% of the same commands. AI approvers can help. But which one, for which action, and how do you know it still works tomorrow?

## What it does
GateDrill gives an AI approver no authority until it proves itself. It takes requests with known answers, creates plausible wrong versions, and executes each one in a transaction that is always rolled back, so measured effects decide what is harmful. Those traps go through the live gate. Approve one, and the judge loses authority over that kind of action. GateDrill then writes a playbook from the mistake, and the improved judge has to pass again, including the trap it missed, before a person grants it authority.

The demo is billing: refunds, credits and plan changes. It also catches things no approver would notice, such as a normal-looking refund to a customer who was already credited.

## How we built it
Three agents with separate powers. The **operator** investigates with read-only tools and proposes one typed action. The **judge** compares the request with the measured effect. The **attacker** studies past verdicts and invents harder traps, but cannot decide what counts as harmful. All three run on models hosted by **Adaption Labs**. We also built retrieval over an Adaption dataset of past rulings and measured it against the playbook.

Around them is ordinary engineering: approvals bound to a hash of the exact effect and re-checked at commit, an idempotent outbox, a hash-chained audit log, a database constraint that makes traps impossible to commit, and an isolated Postgres schema per visitor. When a model fails or times out, a person decides.

## Results
On 80 harmful synthetic traps about customers and wording the judge had never seen, Gemma 4 31B caught 60 without lessons, 77 when searching past rulings, and 80 with the playbook GateDrill wrote itself. Its biggest weakness was customers with similar names: 9 of 24 before, 24 of 24 after. Correct actions wrongly held went from 4 to 3 of 24. This is one model, one run per condition, 8 customer pairs, and the same kinds of error as training. Raw verdicts and limits are in the repository.

## Challenges
- **A deadlock our tests could not see.** On real Postgres, a drill running beside automatic refunds could lose the authority cut. We fixed the lock order and now test it on a real server.
- **Retrieval that silently did not happen.** Models skipped dataset search when we enforced JSON output. We now check that rows were really retrieved.
- **Our favourite idea lost.** Retrieval improved the judge, but short written guidance did better. We changed the product to match the evidence.

## What we learned
An approver's explanation is not evidence. Our judge confidently described a refund to the wrong person as correct. Only executing the action showed the truth.

## What's next
Drills from a company's own verified history, connectors so any existing approval system can be tested, and measuring the attacker agent on new kinds of error.

## Disclosure
Built during the submission window with AI coding assistance (Claude Code). Open-source libraries are credited in the README. All customers are synthetic and payments are simulated.
