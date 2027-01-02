# Workshop

Early preview, not ready for production. The current version is defined in [Core/version.js](Core/version.js).

[Recipe, reference case and next step](RECIPE.md)

The Workshop is an isometric studio with a [scene](Interface/scene.js), [desks](Interface/bureau.js), [workers](Interface/postes.js) and a [Wishlist drawer](Interface/accueil.js). Open it [on the host](http://127.0.0.1:48000/) or use the host's LAN address on a tablet or phone.

[Genie](Core/genie.js) routes work to developers, specialists or [local functions](#local-function-orders). Project leads review deliveries. The [registry](#project-context) holds the assignments for this installation.

## Project context

From the repository root, `node Tools/Workshop/Core/projets.js guides <folder>` lists relevant documents without a database. `contexte` adds the registered roles, pace and unfinished work without contacting providers.

In a linked Git worktree, run `node Tools/Workshop/Core/projets.js contexte` at the root to select the project named by a `marathon/<key>` branch. A registered alias or unique project folder name also works. An explicit path (including `.`) or a nested working directory selects by folder instead.

When a linked checkout has no local database, configuration or test override, `contexte`, `chemin` and `bilan` read the main checkout's Workshop database in read-only mode. They inspect files in the current checkout. This fallback never enables task writes.

From the repository root, use the actual starting directory as the last argument. From a subfolder, invoke the same script by absolute path without an argument.

```powershell
node Tools/Workshop/Core/projets.js contexte .
node Tools/Workshop/Core/projets.js contexte "Productions/Games/Mars LFG/Source"
```

## Find the responsible tool

Use the [studio craft map](../../Tools/CRAFTS.md) to find recipe owners, proposed coverage and shared handoffs before creating a tool. The links below concern current access.

| Task | Starting point |
| --- | --- |
| Create or improve a shared production tool | [Tool template](../../Sources/Master_Templates/Tool/Template%20Tool.md) |
| Compare looks and sound for the same moment | [Art Director](../../Tools/ArtDirector/README.md) (`#outil/artdirection`) · [Edition commands](../../Tools/ArtDirector/index.js) · Compare, keep an edition and reuse its ID in Fabrication or Level Design |
| Plan a place and send dependent work | [Level Design](../../Tools/LevelDesign/README.md) (`#outil/leveldesign`) · Start from a brief or resume a playable study |
| Check recipe credit, next review and pending task | **Tools → Recipe reviews** · [30-day cycle](#recipe-reviews) |
| Create or resume a character | [Soul Forge private portrait studio](../../Tools/SoulForge/README.md) · Distinguish a saved study from a reviewed performer. |
| Audition and develop a voice | [VoiceForge](../../Tools/VoiceForge/README.md) |
| Try and correct movement on a body | [Perfect Motion](../../Tools/PerfectMotion/README.md) |
| Assemble garments and try outfits | [Crazy Threads](../../Tools/CrazyThreads/README.md) · [Wardrobe](../../Catalog/Characters/Wardrobe/) |
| Build or adapt a hard-surface prop | Workshop → Tools → [Fabrication](../../Tools/Fabrication/README.md) (`#outil/fabrication`) · Preview a recipe, print a trial, inspect its views, then send it to TriCatalogue for review · `node Tools/Workshop/Core/projets.js production` |
| Review models, clips and other candidates | [TriCatalogue](../../Tools/TriCatalogue/README.md) · [Shared catalogue operations](Core/LISEZMOI.md) |
| Work with music | [Jukebox](../../Tools/Jukebox/README.md) |
| Explore hair and vehicles | [BarberShop](../../Tools/CrazyThreads/BarberShop/README.md) · [Garage](../../Tools/Garage/README.md) · [Genesis driving trial](../../Productions/Games/Genesis/Source/Genesis/Garage.cpp) |

Offline tools include [Casting](../../Tools/SoulForge/Casting/README.md), [Auditions](../../Tools/VoiceForge/Auditions/README.md), [Library](../../Tools/TriCatalogue/Library/README.md) and [Story Room](../../Tools/StoryRoom/README.md).

This is a navigation guide. Some older tool notes refer to previous paths. Verify current [module registration](Interface/serveur.js), [path resolution](Core/chemins.js) and the actual files before concluding a feature works.

## Designing a creation tool

The goal is for an author to create something directly, with the ease of a finished game. Let the author manipulate what they see, compare before and after, undo and resume. Keep technical steps behind the interaction. Explain a blocked step, show useful progress during generation and let independent work continue. Make instruction optional. Keep rewards, scoring and narrative challenges out of ordinary authoring.

For [character creation and casting](../../Tools/SoulForge/RECIPE.md), start a named Wannabe in the private workspace from a reusable Model or resume its existing profile. Previewing a different body leaves that identity intact. Track references, body, voice, movement and default appearance as individually reviewable steps. A person should be able to adjust proportions directly, hear an original line and see an outfit move. Check dependencies when a choice changes. Preserve unrelated approvals. [Cast](../../Catalog/Characters/Cast/) means ready for a role, with the author's approval. These are design goals. Verify which steps the tools support today.

## Recipe reviews

Inspect each tool’s `RECIPE.md` with `node Tools/Workshop/Core/recettes.js inventaire`. Use `node Tools/Workshop/Core/recettes.js voir <id>` for a single method, including unscheduled trials. Run `node Tools/Workshop/Core/recettes.js suivre` to schedule the first comparison of each active method. Cycle zero records observation only. Blank credit, discovery or approval fields mean unknown or pending. The fingerprint covers the method revision, inputs, procedure and reference case. Check dependencies separately. Repeating the command preserves review dates and history.

For an adopted method, the owner or project lead can register a decision directly before a challenge starts, with discovery credit, date and evidence. Add `--livrable fabrication` or `--livrable motion` for delivery-type statistics when appropriate. An absent token count means unknown.

```text
node Tools/Workshop/Core/recettes.js inscrire --id <slug> --projet <key> --version <revision> --auteur <discoverer> --decouverte <YYYY-MM-DD> --source <recipe> --reference <case> --preuve <evidence> --qui <lead>
node Tools/Workshop/Core/recettes.js voir <slug>
```

Genie checks due dates on the Workshop clock. A due task waits during pause. The current version remains available. For an early review run `node Tools/Workshop/Core/recettes.js defier <slug> "<reason>"`. A worker attaches the [comparison](../../Sources/Master_Templates/Tool/Template%20Tool.md#challenge-each-active-recipe-every-30-days) during the assigned pass using `recettes.js exemple` and `recettes.js proposer <task> <report.json> --qui <worker>`. Review evidence before ordinary task approval. Approval updates the register and starts the next cycle. A version change does not deploy code or migrate existing projects.

## Measuring dispatch at scale

Run `node Tools/Workshop/Core/bench-genie.js` from the root when changing scheduler performance. This explicit [4,000-worker experiment](Core/bench-genie.js) uses temporary SQLite and mock acknowledgements. It includes lease writes and request preparation. It excludes provider latency, inference, commits and review. Timing starts after fixture setup. Compare on the same host. The counters aggregate file reads, full roster queries and fairness writes across the reported runs.

Measure sustained queue delay and provider limits separately before increasing concurrency.

Run `node Tools/Workshop/Core/bench-genie.js 4000 --delivery` for the full cycle. The [delivery experiment](Core/bench-delivery.js) creates 40 temporary Git repositories and 4,000 tiny JSON jobs. Git fast-import writes a separate commit for each job. Genie routes the results to 40 simulated project leads who inspect the checked-out files, reject one wrong result and verify its correction. Success requires 4,001 distinct commits, 4,000 approvals, no open leases and a matching JSON export. SQLite, Git and task transitions are real. No provider, network, inference or human review is timed.

Add `--shared` after `--delivery` to put all jobs in one game repository with one reviewer. A separate dry plan checks two exclusive writers for the same path. The timed run uses independent files. It measures batched commits and reviews, excluding simultaneous Git writers. The batch indexes commit messages once when each identifies one task and the passes overlap. Ambiguous batches retain the full checks. Long review requests keep all IDs and give the command to open each task once.

The dispatcher groups synchronous export requests. The experiment also groups completion and review exports and reads each frozen Git batch once. Independent CLI calls still pay individual costs. Use `avecLot` only while a clean repository is held unchanged for the synchronous check. Unsupported changes fall back to individual checks.

Optional shared concurrency limits live in `workshop.json`. For example, `{"capacity":{"account":{"limit":4,"workers":{"worker-a":4,"worker-b":1}}}}` budgets one parent plus three potential helpers for `worker-a`. A worker can also consume a GPU pool. Genie checks the plan again when reserving a lease. Zero or unknown configured limits pause that pool. Unlisted workers keep their existing limits. Restart dispatchers with identical settings. These weights represent declared concurrency, independent of provider billing or rate limits.

For real writer contention run `node Tools/Workshop/Core/bench-writers.js 24` (2–64 workers, .NET Framework C# compiler on Windows or Mono). Independent processes edit distinct source pairs, compile and execute in separate output paths, then submit through Genie against one temporary SQLite database and one Git worktree. The test checks every commit, preserves unrelated staged and unstaged edits, and rebuilds the combined program from a clean clone. No provider calls.

Workshop submissions with file paths serialize only the Git handoff in each worktree. A SQLite reservation in the Git directory spans status, intent-to-add and targeted commit. It releases on process exit. A timeout, expired pass or file change during the wait stops submission. Review the working files before retrying. Direct Git commands outside the Workshop do not participate. Use exclusive piece reservations for overlapping edits and separate build output directories.

## Interrupted work

Genie checks interrupted deliveries before assigning new work. An explicit finish records the attempt in SQLite and binds it to a Git trailer or an existing commit. Recovery requires the same assignment, unchanged scope and proof on the current branch. The ordinary delivery checks and project review still apply. A partial draft stays on disk for the next worker. After two consecutive interruptions without a recoverable delivery, Genie queues one supervision task for the personal assistant per blocking event. A webhook receipt alone cannot close it. Finishing supervision with a diagnosis on a live pass releases the original task in the same transaction, provided the block is still current. The project lead still reviews the delivery. Three refusals require an explicit restart decision. Supervision never spawns nested supervision. Pause still controls dispatch.

For long jobs, register the worker process with `taches.js prise <pass> --qui <bot> --pid <pid>`. Before releasing a silent or expired webhook pass, Workshop also checks the registered project folder and its Unity subfolder for a held Unity lock or a lock backed by a live editor PID. An unrelated background process gives no protection.

If supervision itself stops twice, the project lead receives one reminder. If both tasks remain blocked after 30 minutes, the configured assistant gets one final reminder. Without a reachable lead the reminder goes straight to the assistant. Each attempt counts even on transport failure. A reminder grants no review rights and reopens neither task. Run `node Tools/Workshop/Core/test-supervision.js --strict` for the isolated scenarios with simulated transport and editor activity.

Run `node Tools/Workshop/Core/test-recovery.js` to kill independent workers in an isolated repository. It advances lease timestamps, mocks transport and the project lead, and checks the task history, commits, pending edits and alerts. Verification commands may run again after a crash. Keep them repeatable.

## Production files

Run `node Tools/Workshop/Core/projets.js bilan` for pending Git paths under Productions grouped by registered folder and lead. The default view covers registered production folders in the shared repository. Use `bilan --all` for an explicit inventory of other Git-visible folders. A completed product can remain available indefinitely without a Workshop mandate. Resume with an explicit project and lead when work is commissioned. `contexte` includes the scoped count and a few paths. The count includes staged edits and deletions. It does not identify the author. During normal review Genie flags leftovers to the lead when the project has no open passes. No extra wakeup or automatic staging.

Keep the project key on deliveries. A task in one project cannot claim files in another registered production in the shared repository. Shared tools remain usable. List individual files after `finir ... --`. Large batches use literal paths over stdin inside Git. Split work at a functional boundary if your shell cannot accept the initial command.

## Automatic deployment

The guarded Windows server on port 48000 checks the local revision every 30 seconds. Changes to runtime JS or JSON under Tools/Workshop/Core, Tools/Workshop/Interface or Core must cite validated Workshop tasks. Tests and documentation alone do not restart the server. Untagged runtime changes require a manual deployment. A dirty runtime tree, pending delivery, open pass, active CLI, dispatch or ordinary HTTP request defers the handoff.

The candidate starts on loopback with temporary data and dispatch disabled. Failed health checks leave the current server running and defer another attempt for five minutes. After a final idle check the old server closes its event streams and exits. The existing Windows guard starts the new process and probes it. Clients can briefly disconnect. Check /api/sante for the startup revision and deployment state. Before releasing the port, the server records outside its process (state file read by the guard) the healthy revision, the revision on trial, and refused revisions, and keeps a read-only `git archive` copy of the healthy code under `Databases/Workshop/versions/`. A released revision stays on trial until the guard has seen it answer `/api/sante` steadily for 60 seconds. If the trial revision exits or freezes after the handoff, the guard marks it refused and starts the last healthy revision from its copy, through `lanceur-releve.js`, without git reset, git checkout or database restore. A refused revision is not released again until a different commit replaces it. A handoff whose task or binder schema is newer than the healthy revision, or older than the current database, is refused. The guard already running keeps its old behaviour until it is restarted; restarting the guard alone does not stop the server. Run `node Tools/Workshop/Interface/test-releve-t872.js` for the isolated rollback checks (dedicated port, mutex, state, database and logs). Run `node Tools/Workshop/Interface/test-deploiement.js` for the isolated checks.

## Coordinating production

Any agent adds a wish or task to the shared queue through one command.

```text
node Tools/Workshop/Core/taches.js ajouter "<title>" --de <requester> [--projet <key>] [--unique] [--role <role>] [--details "<scope, result, verification>"] [--json]
```

`--de` names who asks: yourself, or the owner when relaying the owner's request. Without `--projet`, the project comes from `--parent`, then from the registered production folder you run in, then from the requester's single lead mandate. With no clue, the configured assistant classifies the request. List keys with `taches.js projets`. Without `--role`, any free worker can take the task. Use `--priorite haute` for urgent work and `taches.js --aide` for every option.

This writes to the installed queue. Reuse the returned ID. With `--unique`, exact retries of open requests are deduplicated within the project. Check semantically similar work separately. Keep paused work paused.

**Code handoff.** For a code task with a valid pass, the worker submits a summary and exact paths to [Genie](Core/genie.js). [Delivery](Core/verif-commit.js) can create the targeted local commit. [Checks](Core/taches.js) can also recognise an eligible existing commit citing the task. Keep the task ID and report conflicting edits. A commit records work before review. A refusal returns the task for correction and does not roll back the shared tree. Never reset another worker's changes. Keep private drafts out of Git.

**Legacy Fabrication constraint.** `--livrable fabrication` currently checks Git and Catalogue evidence before review for reusable models. Reserve that path for an authorised Catalogue delivery. For a private trial use the [experiment path](#experiments) when applicable. If a required check only accepts a shared result, report the mismatch instead of copying unapproved work into the Catalogue to pass it. Preserve the review requirement across edits and retries.

[Workshop template](../../Sources/Master_Templates/Workshop/Template%20Workshop.md) · [Bot roles](../../Sources/Master_Templates/Bots/Template%20Bots.md)

Do not replay the historical task queue on startup. Test path migrations against isolated data before reconnecting providers.

Use `node Tools/Workshop/Core/genie.js bot <name>` to register or update a bot. Supply the desired role with `--role charge:<project>` or `--role specialiste:<field>`, or use `--palier ouvrier` to return to the worker pool. The PowerShell shortcut `inscrire-ouvrier.ps1 <name> [-Palier ouvrier|specialiste|charge] [-Role <role>]` uses the same command. It is idempotent: when the webhook file already exists and is valid, it asks nothing and only registers or reactivates the bot. When it writes a file manually, it first saves the old one as `.ancien-<date>`.

For a coding task, address a developer profile such as `--role developpeur:frontier`. Register its local executor with `node Tools/Workshop/Core/genie.js bot <id> --role developpeur:frontier --execution codex --modele <model> --actif oui`. The profile stays outside the general pool. Genie reserves one pass and starts a fresh signed-in Codex CLI in the registered project directory. The task goes to standard input. The normal commit proof and lead review still apply. A missing CLI, unknown directory or unfinished exit blocks the task for inspection. Use `node Tools/Workshop/Core/genie.js tour --a-sec` to preview routing without starting a provider.

The project lead can override automatic effort with `--effort low|medium|high|xhigh` on `taches.js ajouter`. Routine work uses medium, renames low, production assets high and level layout or architecture xhigh. Use `genie.js tour --a-sec --json` for the resolved command, input and attachments. The real reservation replaces `<passe>`. The project registry supplies the vision and lead. A game's active level documents live directly in its Docs folder. Use an unambiguous level-design Markdown file, link the production prompt from it and name the images under refs. Keep retired versions in subfolders.

Genie renews a live local process independently of dispatch speed. Use the finish or block command with the pass ID supplied at dispatch. Inspect `taches.js passe <id> --json` for the requested settings and any metadata reported by the CLI. Null observations mean unconfirmed.

Tools submit corrections through `objets.correctif`. The task and object link share a transaction. The regular catalogue excludes items awaiting a verdict. The triage and verification paths can use `inclureTraitement:true` to inspect them. Approval or cancellation releases the item once all linked requests are closed.

A lead handing off a mandate can run `node Tools/Workshop/Core/taches.js attend <mandate> <dependency> ... --qui <lead> --passe <active-pass>` once. This registers dependencies and releases the pass together. Genie can assign other work and resumes the mandate after validation. A successful automatic proof alone causes no callback.

Review delivery uses the latest finish event. The webhook reserves it for one minute. HTTP acceptance allows 30 minutes to start the review. Opening it with `taches.js voir <id> --qui <lead>` allows two hours for a decision. Outstanding reviews become eligible again when their lease expires or the lead changes. An accepted webhook alone never approves work.


## Experiments

For a bounded study, add `--experience <recipe-id>` to `taches.js ajouter`. Find IDs with `node Tools/Workshop/Core/recettes.js inventaire`. State the question and deciding observation in the brief. Use the existing project and lead. The normal commit, no-code and review rules still apply. Scheduled challenges already have a comparison report and need no second submission.

Genie supplies `Tools/Workshop/Workspace/Temp/<task-id>/` for disposable outputs. Direct CLI trials inherit it through TEMP, TMP, TMPDIR and the shared storage helper. A webhook receives the path in its assignment and must pass it to its tool. An explicit file write can still bypass those defaults. [Temporary cleanup](#studio-temporary-space) removes the scratch folder of a task once the task is validated, discarded or merged. Open, blocked, unreviewed and unknown task folders stay in place. Keep unique inputs, restart checkpoints and proof in their owning durable locations from the outset. Use one normal finish note with two vertical bars.

| Decision | Observation | Last field |
| --- | --- | --- |
| keep | What changed and within which limits | Repository-relative source file changed by the task and present at delivery |
| revisit | What remains uncertain | Smallest decisive next check |
| retire | What failed or became obsolete | Reason to stop |

Read the latest finish note per study and the historical observations from the owning recipes with `node Tools/Workshop/Core/recettes.js experiences [recipe-id]` or alongside `voir <recipe-id>`. Read the task history for earlier attempts. Check review status before reuse. A finish never promotes a recipe or starts another trial by itself.

## Studio temporary space

Temporary files of the studio belong in `Tools/Workshop/Workspace/Temp`, not in the Windows temporary folder. The path is relative to the repository root, so it stays correct if the repository moves. `Tools/Workshop/Workspace/Temp` is ignored by Git by `Tools/Workshop/Workspace/.gitignore`.

One place knows this path: [Launcher/Storage/chemins.js](../../Launcher/Storage/chemins.js), also reachable through [Core/chemins.js](Core/chemins.js).

- JavaScript: `const { tempStudio, tempStudioUnique } = require('<root>/Tools/Workshop/Core/chemins.js');` `tempStudio()` returns the absolute path and creates the folder if it is missing. `tempStudioUnique('prefix-')` creates a unique prefixed subfolder, like `mkdtemp`.
- PowerShell: `$tmp = node Tools/Workshop/Core/chemins.js temp`
- Python: `tmp = subprocess.check_output(['node', 'Tools/Workshop/Core/chemins.js', 'temp'], text=True).strip()`

The command prints the path alone on its line. For isolated trials, `GROK_TEMP` replaces `Tools/Workshop/Workspace/Temp`.

[temp-studio-redir.js](Core/temp-studio-redir.js) sets the process temporary directory before modules read configuration. It preserves an explicit private directory and sets `GIT_CEILING_DIRECTORIES` so trial repositories stay separate. [lancer-tests.js](Core/lancer-tests.js) passes the resolved path to each test through `TEMP`, `TMP` and `TMPDIR`.

Cleanup: a top-level entry of `Tools/Workshop/Workspace/Temp` whose contents are all older than 2 hours is deleted (`--jours N` or `GROK_TEMP_JOURS` changes the age). The scratch folder of a validated, discarded or merged task is deleted at the next pass. `playtime` is always kept. It runs when the Workshop starts and when a Workshop CLI execution ends, and otherwise at most once an hour, when the helper is used or while the Workshop is running, and remembers the last pass in `Tools/Workshop/Workspace/Temp/.dernier-menage`. It never leaves `Tools/Workshop/Workspace/Temp`, never follows junctions or links, does nothing if the folder is missing, and skips entries used by a running process. No Windows scheduled task is involved. To run it now: `node Tools/Workshop/Core/chemins.js menage-temp` (`--quotidien` keeps the once-an-hour limit). Isolated check: `node Tools/Workshop/Core/test-temp-studio.js`.

## Local function orders

For an isolated demonstration, run `node Tools/Workshop/Core/test-genie-fonctions.js`. It creates and removes its own configuration, task database, simulated lead and private draft workspace. No live service is required.

The internal Node interface in [Genie](Core/genie.js) accepts an explicit order from the owner or the project's lead. The example below uses `level-design.apartmentDraft`. A trusted Workshop caller supplies the canonical project key and the authenticated requester. Use a stable order key to make retries idempotent.

~~~js
const order = Genie.commanderFonction({
  projet: projectKey,
  demandeur: lead,
  cle: 'flat-a-01',
  operation: 'level-design.apartmentDraft',
  input: {settings: {palette: 'moss', light: 'sunset'}}
})
~~~

The regular scheduler handles dependencies, pause, reservation and lease expiry. Only [registered operations](../../Launcher/Tools/operations.js) with a private draft adapter accept orders. A local worker calls the tool function with validated settings and an installation-controlled workspace. No bot or model call is needed to create the draft.

For `soulforge.portraitDraft`, use a distinct key per identity and pass `input.settings` matching [Soul Forge](../../Tools/SoulForge/README.md)'s `create` operation, excluding private notes. Pin the body and its SHA-256 from the tool library. Each identity keeps its revision history under the private review workspace.

On delivery, open the Wishlist card to inspect the 3D model, download the exact GLB and JSON, approve the task or change settings and explain the correction. A plain refusal waits for an explicit edit. The original order key continues to identify the same task. Replaying a completed pass can recover a verified draft.

For a trusted caller, `const {settings, proof} = Genie.inspecterFonction(order.id)` provides the current delivery. Submit changes with `Genie.corrigerFonction(order.id, lead, {sha256: proof.sha256, settings, reason})`. After approval, `Genie.paireValideeFonction(order.id, proof.sha256)` verifies and returns the two files for a separate tool-specific handoff. Task approval leaves the Catalogue and productions unchanged. A portrait study still needs casting approval.

The isolated test also accepts `--wishlist` to exercise the touch interface with a local Chromium browser (`CHROME_PATH`) and `playwright-core`.

Images and icons of the Workshop and the Launcher: Created with Grok.
