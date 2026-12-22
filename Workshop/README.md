# Workshop

The Workshop coordinates people, project leads, specialists and developers across Grok Engine productions. The [application](Interface/serveur.js) connects the [shared core](Core/) and specialist tools. [Local records](../Databases/) hold operational state. No bot needs to start to review an idea.

## Project context

From the repository root, use the actual starting directory as the last argument. From a subfolder, invoke the same script by absolute path without an argument.

```powershell
node Workshop/Core/projets.js contexte .
node Workshop/Core/projets.js contexte "Productions/Games/Mars LFG/Source"
```

This reads the installed registry, active bot roles, selected pace and unfinished or unreviewed work without starting providers. A missing lead or unknown pace is not permission to assume control. A registered project can include several tools. Check the nearest README and current assignments before choosing. Keep temporary assignments in the project's active work area, record the owner and affected files before starting the next agent, and release them when verified. Do not treat an empty queue as an instruction to revive discarded work.

## Find the responsible tool

| Task | Starting point |
| --- | --- |
| Create or resume a Wannabe | [SoulForge](../Tools/Characters/SoulForge/LISEZMOI.md) · [Character folders](../Catalog/Characters/) |
| Keep the same Wannabe across tools | [SoulForge home](Chantier/LISEZMOI.md) · Open SoulForge once, then use its tabs |
| Audition and develop a voice | [VoiceForge](../Tools/Characters/VoiceForge/LISEZMOI.md) |
| Try and correct movement on a body | [Perfect Motion](../Tools/Characters/PerfectMotion/LISEZMOI.md) |
| Assemble garments and try outfits | [Crazy Threads](../Tools/Characters/CrazyThreads/LISEZMOI.md) · [Wardrobe](../Catalog/Characters/Wardrobe/) |
| Build or adapt a hard-surface prop | Workshop → Tools → [Fabrication](../Tools/Props/) (`#outil/fabrication`) · Preview a recipe, print a trial, inspect its views, then send it to TriCatalogue for review · `node Workshop/Core/projets.js production` |
| Review models, clips and other candidates | [TriCatalogue](../Tools/Catalogue/TriCatalogue/LISEZMOI.md) · [Shared catalogue operations](Core/LISEZMOI.md) |
| Work with music | [Jukebox](../Tools/Audio/Jukebox/LISEZMOI.md) |
| Explore hair and vehicles | [BarberShop](../Tools/Characters/BarberShop/) is a placeholder. [Garage](../Tools/Vehicles/Garage/README.md) describes the intended tool. [Genesis vehicle code](../Productions/Games/Genesis/Source/Genesis/Garage.cpp) handles the current interactive trial. |

This is a navigation guide. Some older tool notes refer to previous paths. Verify current [module registration](Interface/serveur.js), [path resolution](Core/chemins.js) and the actual files before concluding a feature works. [MetaHuman work](../Tools/Integrations/MetaHuman/) provides implementation context for some tools.

## Designing a creation tool

The goal is for an author to create something directly, with the ease of a finished game. Let the author manipulate what they see, compare before and after, undo and resume. Keep technical steps behind the interaction. Explain a blocked step, show useful progress during generation and let independent work continue. Make instruction optional. Keep rewards, scoring and narrative challenges out of ordinary authoring.

For [character creation and casting](../Sources/Master_Templates/Game/Template%20Game.md#casting-and-identity), start a named [Wannabe](../Catalog/Characters/Wannabe/) from a reusable Model or resume its existing profile. Previewing a different body leaves that identity intact. Track references, body, voice, movement and default appearance as individually reviewable steps. A person should be able to adjust proportions directly, hear an original line and see an outfit move. Check dependencies when a choice changes. Preserve unrelated approvals. [Cast](../Catalog/Characters/Cast/) means ready for a role, with the author's approval. These are design goals. Verify which steps the tools support today.

## Coordinating production

A conversation can remain exploratory. Once work is commissioned, use the shared task list for human, agent and project lead requests. Check the installed queue, available workers and user-selected pace before dispatch. A specialist should own a meaningful result through verification. Surface blocked jobs and their reasons for the author to resolve.

For an authorized bot handoff, use the resolved key and the actual requester. Use the existing project lead role for project decisions, an assigned specialist only when a craft judgment is required, and a developer for independent execution. A coordinating chat is not automatically a registered bot. The database dispatches bots. Never impersonate the owner or manufacture a lead.

```text
node Workshop/Core/taches.js ajouter "<title>" --unique --projet <key> --de <requester> --palier ouvrier --details "<scope, result, verification>" --json
```

This writes to the installed queue. Reuse the returned ID. Exact retries of open requests are deduplicated within the project. Check semantically similar work separately. Keep paused work paused.

For a hard-surface model order, include `--livrable fabrication` on `ajouter` or `souhait` (API `livrable: "fabrication"`). The Workshop retains the required delivery across edits and retries. The task brief can describe the outcome in any language. A recipe commit and a verified catalogue model are required before review.

For a batch, inspect existing assets and define acceptance criteria. Try a representative item in its intended context, then a varied sample to expose exceptions. Estimate cost, throughput and review effort before scaling within the approved scope. Use deterministic checks where possible. Assign suitable work to bots and route candidates through TriCatalogue. Link corrections to the same item and verify that reopening it preserves the verdict. Stop the run if failures repeat or the agreed limit is reached.

[Workshop template](../Sources/Master_Templates/Workshop/Template%20Workshop.md) · [Bot roles](../Sources/Master_Templates/Bots/Template%20Bots.md)

Do not replay the historical task queue on startup. Test path migrations against isolated data before reconnecting providers.

Use `node Workshop/Core/genie.js bot <name>` to register or update a bot. Supply the desired role with `--role charge:<project>` or `--role specialiste:<field>`, or use `--palier ouvrier` to return to the worker pool. The PowerShell shortcut `inscrire-ouvrier.ps1 <name> [-Palier ouvrier|specialiste|charge] [-Role <role>]` uses the same command. It is idempotent: when the webhook file already exists and is valid, it asks nothing and only registers or reactivates the bot. When it writes a file manually, it first saves the old one as `.ancien-<date>`.

For a coding task, address a developer profile such as `--role developpeur:frontier`. Register its local executor with `node Workshop/Core/genie.js bot astra --role developpeur:frontier --execution codex --modele gpt-6.3-astra --actif oui`. The profile stays outside the general pool. Genie reserves one pass and starts a fresh signed-in Codex CLI in the registered project directory. The task goes to standard input. The normal commit proof and lead review still apply. A missing CLI, unknown directory or unfinished exit blocks the task for inspection. Use `node Workshop/Core/genie.js tour --a-sec` to preview routing without starting a provider.

The project lead can override automatic effort with `--effort low|medium|high|xhigh` on `taches.js ajouter`. Routine work uses medium, renames low, production assets high and level layout or architecture xhigh. Use `genie.js tour --a-sec --json` for the resolved command, input and attachments. The real reservation replaces `<passe>`. The project registry supplies the vision and lead. A game's active level documents live directly in its Docs folder. Use an unambiguous level-design Markdown file, link the production prompt from it and name the images under refs. Keep retired versions in subfolders.

Genie renews a live local process independently of dispatch speed. Use the finish or block command with the pass ID supplied at dispatch. Inspect `taches.js passe <id> --json` for the requested settings and any metadata reported by the CLI. Null observations mean unconfirmed.

Tools submit corrections through `objets.correctif`. The task and object link share a transaction. The regular catalogue excludes items awaiting a verdict. The triage and verification paths can use `inclureTraitement:true` to inspect them. Approval or cancellation releases the item once all linked requests are closed.

Review delivery uses the latest finish event. The webhook reserves it for one minute. HTTP acceptance allows 30 minutes to start the review. Opening it with `taches.js voir <id> --qui <lead>` allows two hours for a decision. Outstanding reviews become eligible again when their lease expires or the lead changes. An accepted webhook alone never approves work.
