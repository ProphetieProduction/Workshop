# Continue an authored social story

Use the **Write my story** export. Keep the original ZIP and receipt immutable. Your content pipeline should verify the receipt and select a trusted revision before loading it. Read UTF-8 `quests.json` and the primary `social-memory.json` from that revision. The primary memory includes the policy, people, named locations, incidents, time, prior requests, role-free quest records and the state of each resident. The other memories are projections for individual residents.

The production supplies the player interface, associates its characters with the roster and decides when to commit a save. There is no editor, market loop, renderer, network service or managed selection implementation in this package.

## C++20

Use `Story.h` and `GrokStoryNative.lib` with the matching MSVC architecture and release CRT (`/MD /EHsc`). Alternatively compile `Story.cpp` with the studio Simulation headers, the sibling `Quests/QuestRules.h` and the include root for nlohmann/json. Only the implementation uses that JSON library. The Windows build used version 3.11.2.

```cpp
#include "Story.h"

std::string play(std::string_view table, std::string_view memory) {
    Social::Story story(table, memory);
    auto cast = story.Describe();
    auto arrival = story.Act("travel", 2, 2);
    auto checkpoint = story.Save();
    Social::Story resumed(table, checkpoint);
    auto consequence = resumed.Act("appeal", 2);
    auto secondResident = resumed.Save(2);
    return resumed.Save();
}
```

In an Unreal project compile this boundary with exceptions enabled or link the matching static library. Catch exceptions in the adapter before returning to engine code. Keep one owner per session. Read the returned JSON before deciding how to present its consequences.

## Unity C#

Add `Story.cs` and the matching `GrokStory.dll` native plugin. Select only the architecture of the target process. The managed file calls the same C++ session through the C ABI. It needs neither an editor assembly nor a JSON package. Use the production's parser to inspect the UTF-8 results.

```csharp
using (var scene = new Grok.Social.Story(tableJson, primaryMemoryJson))
{
    string cast = scene.Describe();
    string arrival = scene.Act("travel", 2, 2);
    string checkpoint = scene.Save();
    using (var resumed = new Grok.Social.Story(tableJson, checkpoint))
    {
        string result = resumed.Act("appeal", 2);
        string save = resumed.Save();
    }
}
```

## Calling the story

All slots are one-based. Use the numbers from `Describe()`, never display names as keys. The descriptor has `title`, `places`, `incident`, `text`, `month`, `people` and `quests`. Each person includes `who`, `name`, `place`, `trust`, `bond`, `witness`, `source` and `canTell`. Zero place means home and zero source means no intermediary. Each quest gives its title, step, current goal and outcome.

| Act arguments | Interaction |
| --- | --- |
| `"travel", who, destination` | Move to a location in the story |
| `"confide", recipient, speaker` | Try to share the current incident privately |
| `"spread", who` | Try to pass the account among people in that place |
| `"admit", who`, `"bluff", who`, `"appeal", who` | Tell the truth, bluff or ask for support |
| `"invite", who` | Ask this resident to provide shelter |
| `"settle", who` | Attempt to repair a prior dispute using the existing balance |
| `"incident", witness, 0, text` | Add an incident with its own account |
| `"recall", who, number` | Return to an earlier incident |
| `"next", who` | Advance the month while keeping the selected person |

Each successful call performs a new gesture. It returns JSON with the move, current social facts, contact reply, new report count, housing change, repair cost and ordered `events`. Inspect facts such as `group.vouched` and `group.confided` for the observed effect. Each event gives its request ID, anchor, tick, cycle and a `batch`. A batch can be empty when the action has no quest consequence. Its entries include `quest`, `step`, `outcome`, `continuation`, `label` and `goal`. Completing a quest can dispatch another request under `outcome:<quest>` in the same call. The common selector decides both batches. Do not send that consequence again.

Both examples use the checkpoint from **Les veilleuses du large**. Alix has already heard the confidence and the truth. Traveling to the pier gives an empty batch, then the appeal ends the second quest. A different trust history or rumour threshold can lead to refusal. A refusal is a successful simulation. A rejected command throws and leaves the previous save intact.

Save the primary response of `Save()` under a new private save identifier paired with the approved table revision. The result keeps the standard memory schema. It is a save, not a replacement receipt for the author's ZIP. `Save(who)` returns the memory for that person. Slot one is the only complete checkpoint. Keep the original table alongside it. Do not replay previously accepted gestures after loading. If a client retries network commands, the production must deduplicate those commands before calling `Act`.

`Story::Inspect(tableJson, memoryJson)` opens the same checkpoint through the playback constructor without taking a turn. It returns a JSON preview with status `ready`, a list of production requirements with status `host`, or `invalid` if the reader rejects the data. Support for the current checkpoint does not guarantee a future quest will be reachable.

## Limits

This adapter accepts the authored encounter and outcome vocabulary. External roles, game-only facts, scene blocks, host actions and non-social quest tables require the production's own host. The adapter rejects unsupported bindings. It is designed for verified studio exports. It is not an archive reader, schema validator or a migration tool for changing the table under an active save. Changes to a route, cast or policy should be rehearsed and approved before adoption. The memory extension retains the original key `localExtensions.market` for compatibility. No store opens or closes here. The calendar follows the memory contract, 2030 through 2060.

The Windows x64 [editor check](README.md#using-both-apis-in-windows-editors) ran the same checkpoint in Unreal 5.9 Development Editor (-game) and Unity 6000.3.31f1 batch mode. Both changed the visit from Shopping to Home when closing moved to minute 300. Unity reproduced the arrival, opened Unreal's save and returned the same appeal (chapter-2, kept) and final memory byte for byte. This covers editor hosts. Other platforms, IL2CPP, packaged players and signed deployment need their own builds and tests.
