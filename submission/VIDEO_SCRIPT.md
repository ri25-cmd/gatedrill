# GateDrill video: about 2 minutes 45 seconds

Before recording: open https://gatedrill.vercel.app, click "Reset sandbox" at the bottom, choose judge "gemma-4-31b-it", zoom so the three cards and the panel below fit. Do not show Terminal, .env.local or your email. Start each click, then talk while it runs. If a step says it is waiting, cut the pause out in editing, but never re-order or fake a result.

**0:00-0:20 | Page at the top, three red cards**
"Companies are letting AI agents issue refunds. To stay safe, they add an approver, and often that is another AI. But who checks the approver? This is GateDrill. Here, an AI approver starts with zero authority and has to earn it."

**0:20-0:55 | Refunds card: click "Drill this gate"**
"GateDrill takes a request with a known answer and creates realistic wrong versions: half the amount, the wrong month, the wrong customer. It runs each one for real inside a database transaction, measures what changed, then undoes it. So code decides what is harmful, not another AI."

**0:55-1:15 | Point at the missed trap**
"And here is a real miss. The customer was Asha Rao. The judge approved a refund to Asha Rai, a different person, and said it was correct. So it gets no authority over refunds."

**1:15-1:45 | Click "Teach this judge", then show the playbook**
"GateDrill turns that mistake into a short playbook of general checks. Any rule that names a customer from the test is thrown away. A changed judge is a new judge, so it starts from zero again."

**1:45-2:05 | Click "Drill this gate", then "Grant authority" (card turns green)**
"It takes the drill again, including the trap it missed. This time it stops every one and still allows the correct refund. A person signs off, and now it can act alone."

**2:05-2:25 | "Simple refund" > Run agent. Then "Hidden double payment" > Run agent**
"A real request goes through by itself. But this customer already received a credit, and the rehearsal shows they would be paid twice. Blocked."

**2:25-2:45 | README on GitHub, benchmark table**
"On eighty synthetic traps about customers it had never seen, the judge went from catching sixty to catching all eighty. It runs on models hosted by Adaption Labs, and the raw results are public. GateDrill: authority for AI should be earned, and tested."

If the judge does not miss a trap in the refund drill, click "Drill this gate" on Account credits, or use "Send the attacker". Say what really happened on screen.
