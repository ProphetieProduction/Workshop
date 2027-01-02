# Shared quest selection

These three adapters select the same ordered batch from **grok.logic.quests/2**. The only interchange file is the [studio contract](../../../Catalog/Studio/Contracts/quests.schema.json). [Logic](../../../Tools/Logic/README.md) authors and rehearses the table. Production code imports just the adapter for its platform and provides the vocabulary.

## C++20

Make this directory an include path, or distribute [QuestRules.h](QuestRules.h) as a single header. No game, renderer, runtime library, plugin or Unreal module is required. Use your own JSON loader. Validate the contract and reject duplicate quest or role names and missing step destinations during loading. Preserve the order of the array of quests, each role list, each step’s edges and the actions in an edge. Keep every member of a group available during selection, even on other triggers.

Use UTF-8 keys, signed 32-bit weights and priorities, signed 64-bit event ticks and a nonempty unique request ID. Use a stable index into the host’s immutable edge table as payload. A start or edge has exactly one destination. Give every edge without a condition the default true predicate. Decode all, any and not into the predicate op with their nested children. Decode a fact comparison into fact, op and canonical string value. The host resolves extra conditions, presentation, actions and resource policy.

```cpp
#include "QuestRules.h"
using namespace QuestRules;
using Payload = int;

// host.read checks the unchanged snapshot and returns std::nullopt for
// absence. host.eligible resolves opaque conditions on the indexed edge.
template<class Host>
auto Preview(const std::vector<Quest<Payload>>& book, const Request& request,
             const Host& host) {
    return Select(book, request, host.last(request.anchor), host.tick(),
        host.actorIds(),
        [&](const Key& id) -> Record { return host.load(id); },
        [&](const Key& k, const Key& a) -> std::optional<Key> { return host.read(k,a); },
        [&](Payload i, const Key& a) { return host.eligible(i,a); });
}
```

Set each edge’s exclusive bit at load time using the host policy. For example, a host may reserve one foreground presentation whenever a scene opens or a destination step blocks. Continuing foreground ownership from a previous event belongs in eligibility. Predicate matching binds named tags in edge fact keys. The primary token in the comparison value refers to the candidate. Use Bind on host strings for named roles and supply the host’s own expansion of the primary actor token in action fields.

Reserve a group for as long as its record has an open step. A single event may consume a cast member, exclusive foreground or group once. A transition never triggers a second edge in the same request. Keep the entire cast, step, outcome, cycle and last accepted request in the record.

## Unity / Mono

Compile [PortableQuests.cs](PortableQuests.cs) against the host’s Newtonsoft.Json. It has no UnityEngine dependency. Construct Grok.Logic.PortableQuests once from the validated JSON string. Set Host.actors, read, allowed and exclusive. Return a default Fact on absence. Select takes ID, anchor, tick, cycle and host. Dispatch adds a batch commit callback. Use Proposal.Expand for string-valued payloads. Save Snapshot alongside the world and Restore on resume.

## JavaScript

Load [quests.js](quests.js) with CommonJS or its classic browser script. Call validate(table, schema), then select(table, request, snapshot, host). The snapshot holds tick, seen keyed by anchor and records keyed by quest ID. Supply ordered actors, read, allowed and exclusive. A reader returns undefined for an absent fact. The optional transact helper stages ordered expanded actions through apply(draft, action, proposal). Return false to abort. For exact 64-bit values beyond the JavaScript safe integer range, pass decimal strings.

## Host responsibility

Run decisions on a single immutable snapshot. Stage effects, records, tick and the consumed request identity together. If any action fails, discard the entire staged copy. No irreversible side effects belong in read callbacks. Maintain a longer request ledger separately when the application can redeliver older IDs with equal ticks. Validate existing step IDs and bindings before migrations. A changed table cannot derive a meaning for deleted steps.

[The verification script](../../../Tools/Logic/verify.ps1) supports a standalone pass. Copy this folder, the studio schema and the four verification files (verify.ps1, reference.cpp, Differential.cs and test-quests.js) into the corresponding paths in an empty workspace. Run verify.ps1 with an existing private output directory and -Standalone. The adapter consumes a publishing example independent of game data. The full repository pass also runs against the original C++ reference and both live tables.
