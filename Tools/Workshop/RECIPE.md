# Workshop

## Recipe · workshop · active

**Version** · 1

**Credit** · unknown

**Bot ID** · unknown

**Discovered** · unknown

**Review** · First due 2027-01-22 UTC. Live cycle via `node Tools/Workshop/Core/recettes.js voir workshop` from the repository root.

## Studio method · candidate 4

Keep one accountable task and its decision. Bring project, requester, deliverable, affected source and revision, acceptance observation, dependencies and available capabilities. Resolve the lead from the submitting mandate or project, then the configured assistant fallback. A paper queue orders work only.

**[Manual path](../../Sources/Master_Templates/Tool/Template%20Tool.md#work-without-an-ai-budget)** · A person can prepare, order and revise requests, inspect evidence and reopen the queue through the authorized service. Offline retain a private request until acknowledged. Default ordinary research and delivery to eligible developers. Use a specialist address for required conversational history. With AI disabled retain model-dependent work as waiting. Reconnecting alone grants no authority to dispatch it.

1. Look for the same project, deliverable, input revision and intended correction. A different title or reporter alone does not create work. Attach evidence to the existing request. Keep distinct corrections separate and flag overlapping writes. Recheck the latest accepted revision before issuing a replacement.
2. Dispatch only after authorization and prerequisites. Genie owns pace. Pause stops new assignments and preserves started work. Record the task ID and claim before retrying. If interrupted, reconcile the recorded delivery and worker state before reassigning. See [coordination](README.md#coordinating-production).
3. Example T7 targets garment G7 rev 1, cuff at frame 18. On delivery check the returned revision, required commit or allowed evidence and the stated retest. Use the existing proof or responsible reviewer. Rejection returns T7 with the failing observation. At the [third refusal](Core/taches.js) stop automatic retries and refer the blocked case for supervision.
4. Retain the evidence reference and decision on the same task for each attempt. Example T7, G7 rev 2, frame 18 still intersects, refusal 2. If the next delivery fails, verify blocked status and the supervision reference before any further assignment. On approval retain the same task ID and accepted revision. For a catalogue correction return the repaired revision to [TriCatalogue](../../Tools/TriCatalogue/RECIPE.md) for author review. Advance independent work without assigning a watcher.

### Retained control · v1

Use this registered method in production. The candidate above is for paper comparisons until adoption.

## Result and inputs

One traceable assignment and decision. Use project, requester, expected result, available worker, verification and responsible lead.

Resolve the project, define a deliverable and assign a role. Genie dispatches at the selected pace. The responsible craft delivers evidence for review.

## Method

1. Resolve the project and lead. Keep the submitting lead when known, otherwise use the project owner or the configured personal assistant as fallback. Search for the same open result before adding work.
2. Record dependencies and a deliverable. At pause keep new work waiting. On resume dispatch one eligible item to a free worker. Allow started work to finish. Log the assignment before retrying.
3. Review the returned revision and evidence. Route rejection to the same task with a concrete correction. Escalate repeated failure. Confirm the final decision by ID. A paper queue tests ordering only.

## Check

**Reference** · Run [isolated dispatch checks](Core/test-recettes.js). Confirm pause, a single dispatch and a single decision before changing a live queue.

**Evidence** · [Task lifecycle](Core/taches.js). Supporting material. Reproduce the case before claiming a result.

**Cost** · Unknown. Record elapsed time, retries, hardware, fees and measured tokens per accepted result.

## Industrialization

**[Recheck](../../Sources/Shared/Standards/Composite%20Assets.md#selective-review)** · On delivery, report exact uses in the latest approved assembly to the lead. Reuse unchanged approvals and keep the previous assembly visible until its replacement is accepted.

**Stages** · Recipe active / Functions Working / Interface Web / Plugin Partial

**Next** · Compare a correction on the tablet and in Genesis.

**Local host** · [floor.preview(snapshot)](Core/floor.js) accepts a complete Workshop status or desk snapshot supplied by the caller, for example `{bots:{a:{statut:'attente',phase:'reception'}}}`. Render each anonymous `stations` group `count` times. A reservation or delivery awaiting confirmation counts under `waiting` and `unconfirmed`. The `blocked`, `questions` and `review` totals sum reported tasks and questions, not seats. Unknown status stays unknown. The [isolated check](Core/test-floor.js) covers 4,000 synthetic seats without opening a database or starting work.
