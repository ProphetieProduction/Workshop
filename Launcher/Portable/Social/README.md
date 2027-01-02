# Social simulation

The eight standard C++ headers in [Simulation](Simulation) originate in Underground Trash Life, `Unreal/Source/UTL/Simulation`, last changed there at `f0feb01477ad148a05ba9d87ddddae6eb520b120`. They run without game files, renderer, random generator, network, model, catalogue or engine SDK. Existing games choose when to adopt this copy. Keep rule changes in the headers. [Bridge.cpp](Bridge.cpp) adapts data for the C ABI and [Social.cs](Social.cs) calls it through P/Invoke.

## Continue a downloaded story

[Story.md](Story.md) describes the C++20 interface, C# façade, gestures, event batches, memory saves and scope. Use this path for authored social stories. It shares [Encounter.h](Simulation/Encounter.h), [RuleFields.h](Simulation/RuleFields.h) and the [quest selector](../Quests/QuestRules.h) with the studio. The direct per-domain API below remains independent of the optional JSON reader.

To build for Windows, give [build-story.ps1](build-story.ps1) a new output folder, an existing include root containing `nlohmann/json.hpp`, and the corresponding license. For a vcpkg layout the script also recognises the adjacent `share/nlohmann-json/copyright`. The implementation was tested with nlohmann/json 3.11.2 and MSVC 2022. The native build requires neither editor nor a project export.

```powershell
./Launcher/Portable/Social/build-story.ps1 -Output "$env:TEMP/MyStorySDK" -Architecture x64 -JsonInclude $include -LicenseFile $license
```

Only the public header and static library are needed by an MSVC client. Unity consumes the managed file and native plugin for its process architecture. Keep the guide and third-party notice with the artifacts. No source tree or private rehearsal is copied into the output. The build writes intermediate files into a separate temporary directory.

### Perception and testimony

Simulation/Perception.h uses Station Invaders' MeridianCrew gaze test,
LabHabitat sight margin and MeridianAcoustics attenuation. The game supplies
the actual nearest blocking hit in metres (-1 for no hit), range, forward
dot product, eligibility, concealment, shell state, wall count, energy,
absolute vertical separation and surface contact. Set Eligible only after
your own proximity and attention checks. Unity uses Stimulus.Perceive with
Senses.Defaults. Unreal calls Civil::Perceive. Air is the attenuated energy,
Contact the structural signal and Cutoff the audio filter frequency.

Call Reading.Witness in Unity or Civil::Witness in Unreal. Pass the witness,
month, actor and observed event, a separate sound subject and incident,
and your hearing threshold. A concealed actor cannot be identified by
the sound alone. Use zero for an unavailable subject. Validate the returned
report, check NewTo against the witness's history and persist it before
calling Spread. Only pass the known subject and event to the relay.
The combined studio check compares 528 samples with Station's C# source.

### Civilian pay and trade

Simulation/Pay.h follows UTL's PayAdvance, NightPay and NightDistrict at
cd4fb32b. Use Civil::Payroll in Unreal or Envelope.Payroll in Unity with
PayTerms.Defaults. Store one Envelope per original completed job. Populate
Wage once from its verified listing and supply a positive absolute month.
Set Verified only when the work record and held envelope match. The host
sets CanClaim for an eligible scene and CanCall for access to the lender.
Use the relationship facts from the lender's own memory at Ask.

Ask records a refusal or a binding quote. Accept or Reduce during that month
pays the advance and requests the remainder. Decline keeps the ordinary
claim available. Sign pays directly. Request chooses collection without
signing. Collect releases a requested balance in a later month or at campaign
end. Ended does not enrol anyone automatically. Persist the envelope, both
balances and the host's corresponding event together after each accepted
action. A replay with the persisted Paid flag cannot credit the job twice.

Balance.Settle pairs income or expenses with a counterparty whose balance
may become negative. Use the existing Trade.Buy, Account.Receive and
Account.Pay (World.Buy, Receive and Pay in Unity) for retail, stock on
credit and supplier payments. Write the updated balances back once. The
suite follows a wage advance spent in Unreal through collection, restocking,
sale and repayment in Unity. Its temporary CSV is test data only.

### Using both APIs in Windows editors

In PowerShell 7 build a fresh Win64 kit outside your project. Use the same approved revision for both hosts. Keep the generated third-party notice with the distribution.

```powershell
$engine='C:/Program Files/Epic Games/UE_5.9/Engine'
$include="$engine/Plugins/Runtime/GeoReferencing/Source/ThirdParty/vcpkg-installed/overlay-x64-windows/include"
$unity='C:/Program Files/Unity/Hub/Editor/6000.3.31f1/Editor/Unity.exe'
$kit=Join-Path $env:TEMP ("social-kit-"+[guid]::NewGuid())
./Launcher/Portable/Social/build-story.ps1 -Engines -Output $kit -JsonInclude $include
```

* Unreal 5.9, Win64 Development Editor. Copy the kit's `Source/GrokSocial` into your project's Source folder. In the consuming module's Build.cs add `PrivateDependencyModuleNames.Add("GrokSocial");` and enable `bEnableExceptions=true;` for the story reader. Include `Simulation/Schedule.h` for daily decisions or `Story.h` for authored sessions. Catch exceptions at the caller and convert Unreal strings to UTF-8. Rebuild when the installed module changes.
* Unity 6, Windows x64 editor. With Unity closed, copy the kit's `Assets/GrokSocial` into Assets. Keep Plugins/x86_64 intact. Use `Grok.Social.World` for rules and a disposable `Grok.Social.Story` for the checkpoint. Restart Unity before replacing native plugins. Android headsets and IL2CPP need their own native builds and checks.

To repeat the editor check, set `$story` to the desktop ZIP described below. Use a new private output directory. The check reserves the studio hardware queue, builds a minimal project, runs Unreal without graphics, then starts Unity in batch mode. The temporary projects are removed on exit. Keep the logs and resulting story state private.

```powershell
& "$engine/Binaries/ThirdParty/Python3/Win64/python.exe" -B Launcher/Portable/Social/Tests/Editors.py --kit $kit --bundle $story --engine $engine --unity $unity --output "$kit/proof"
```

For Unity Android ARM64 use the [shared IL2CPP build and player check](../README.md#unity-6-android-arm64-and-il2cpp).

### Independent client proof

[verify-story.ps1](verify-story.ps1) runs the two clients on the authored **Les veilleuses du large** fixture in a temporary copy of only the native sources and the public client. Pass the desktop ZIP from the [Logic story rehearsal](../../../Tools/Logic/RECIPE.md#linked-stories). The optional opening ZIP is the same story exported before the first confidence. No private fixtures are installed in the studio runtime.

```powershell
./Launcher/Portable/Social/verify-story.ps1 -Bundle $story -Opening $opening -JsonInclude $include -LicenseFile $license -UnityData $editorData
```

The native executable links the packaged x64 library. Mono's compiler builds the same managed client tested under the 64-bit CLR and the Unity Mono interpreter, with the matching plugin. Each reads the other client's save. The check also changes one policy, attempts an invalid gesture, records another incident and restores the first account. If the opening is supplied, its two choices must regenerate the downloaded checkpoint and the second quest's notification. For a separate comparison with the authoring tool, run `node Tools/Logic/test-story-handoff.js $proofDirectory $story` using the printed directory.

## Native use

Expose this folder as an include root to an Unreal module or standalone C++20 target. Include only the required headers. Exclude the bridge and tests from the module's sources. The original call expressions work with defaults. Hosts using function pointers should account for the new final argument and the additional overloads.

```cpp
#include "Simulation/Schedule.h"
#include "Simulation/CrewTies.h"

Social::Rules port;
port.Closing = 600;
port.RivalPrice = 12;
auto visit = Civil::At({300,400},465,Civil::Goal::Visit,5,0,false,false,460,port);
int repair = CrewTies::History{0,1,0}.Repair(4,port);
int ordinary = CrewTies::History{0,1,0}.Repair(4); // 20
```

The host owns identity, scale, units, elapsed time and all mutable state. Pass a local [Rules](Simulation/Rules.h) by const reference. Explicit calendar lengths, wage and supplier terms, credit, closure term, sponsorship cost, duration and rumour lifetime remain call arguments. Choose coherent nonnegative costs and durations, ordered age thresholds and signed 32-bit input ranges that keep intermediate calculations representable. Use the same calendar unit for timestamps and policy durations. Zero is the original unset timestamp and the null ID in integer calls.

| Header | Host responsibility and decisions |
|---|---|
| CivilLife | Supply priorities, feasible plans with the fallback first, perception and intent. Receive the preferred plan or dialogue outcome and deltas. |
| Memory | Supply a stable roster of public witnesses, events and prior accounts. Snapshot diffusion selects the first eligible source in roster order. Apply contact changes per direction. |
| CrewTies | Pass selection history, peace and available funds for attitudes, repair, sharing and hiring. |
| Neighbours | Track hosting, protection and departure dates for invitations, strain, separation and stays. |
| HouseholdRules | Keep outstanding shares, wallet and till. Evaluate refusals, collection, sponsor eligibility and temporary discounts. |
| LabourRules | Preserve application and vacancy order. Contracts address zero-based pool indices. The host applies accepted assignments. |
| Schedule | Use half-open shifts and absolute times. Supply journey stops, evaluate activity and quote prices, then commit purchases. |
| CounterRules | Track stock, reserve, pressure, shortages and recovery. Transfer capital, stock and debt through distinct buyer and supplier accounts. |

## Unity and other native clients

Build [Bridge.cpp](Bridge.cpp) as a shared library with C++20 and exceptions enabled for the target CPU. Place the matching `GrokSocial.dll` in the Unity project's Windows Plugins folder with the appropriate CPU and platform import settings. Include [Social.cs](Social.cs) in the project. Distribute the binding and binary together. The x86 DLL built for the standalone Mono test belongs only with an x86 process. A 64-bit editor or player needs the x64 library. Other platforms require their own builds and player qualification.

```csharp
using Grok.Social;

var port = new World();
port.Policy.RivalPrice = 12;
var history = new History { Passed = 1 };
int repair = port.Repair(history, 4);
int ordinary = new World().Repair(history, 4);
```

Use `Rules.Defaults` or `new World()` to obtain native defaults. A zero-initialised C# struct has no policy values. Each world owns its policy. Synchronise writes to a shared instance. Input flags in packed records use 0 and 1. Keep distinct positive integer handles for nonempty IDs and resolve them through the production's own identity map. The native templates still accept string identifiers.

[Bridge.h](Bridge.h) exposes the versioned C calling convention. Pass valid pointers and sizes, writable storage for outputs and caller-owned contiguous arrays. Spread needs at most one output per listener. Match needs at most the smaller input count. Array operations return the actual count and report invalid buffers or allocation failures with −1. Native calls retain no managed memory. Keep the field order and enum ordinals in sync and introduce a new ABI prefix for incompatible revisions.

## Memory and dialogue

Continue to use [social-memory/1](../../../Catalog/Studio/Contracts/social-memory.schema.json) for exchange. A C++ account or bridge report is a simulation input. The host keeps the receiving NPC as owner, resolves IDs and supplies a calendar year, stable memory ID, summary and certainty. Append the result of `World.ToMemory` to that NPC's existing memories. A relayed event uses `rumor` and the original speaker in `heardFromId`. Direct observations use `direct_witness`. Keep event identity, subject, source and absolute month in the host's existing `localExtensions` when the autobiography must be replayable. Deduplicate with `NewTo` before emitting another entry. Preserve unrelated media, phone and message records. A contact bond and a monetary debt have different meanings. The host maps relationship units and limits explicitly. Record the authoritative reply and accepted changes in `dialogueEnvelope` before rendering any dialogue.

## Verification

Run `./Launcher/Portable/Social/verify.ps1 Tools/Workshop/Workspace/Temp` in PowerShell 7 with Visual Studio 2022 Community and Unity's Mono tools installed. Override `-VcVars` and `-UnityData` as needed. Each invocation uses a fresh output directory. The same script runs in an isolated distribution, skipping the optional schema check when the catalogue is absent.

The suite builds a C++ caller, a C11 x64 consumer, a Windows CLR x64 client and a client for the installed Unity Mono architecture. It compares the original policy, an alternate policy across all eight modules and a return to defaults. It also exercises every managed operation, array marshaling, transfer failures and private rumour sources. [The independent studio comparison](../test-social.ps1) checks defaults against the original game when its sources are available. These are CPU checks. Unreal packaging, the Unity editor, IL2CPP and player execution require separate integration tests.

From the studio root in PowerShell 7, run the seven upstream suites and compare 6,480 scenarios across the original headers, the shared headers and the C# binding. Substitute your installed Unity version. Omit `-UnityData` for a C++ comparison only.

```powershell
./Launcher/Portable/test-social.ps1 -UnityData 'C:/Program Files/Unity/Hub/Editor/6000.3.31f1/Editor/Data'
```
