# Portable model pairs

A download contains `<id>.glb` and `<id>.json` side by side.
Run `node Launcher/Portable/verify.js path/to/<id>.json` from the checkout before
import. The command checks filenames, model structure, embedded image references,
source units, axes, byte count, SHA-256, provenance shape and destruction settings.
It exits nonzero on mismatch. It cannot authenticate the author, resolve project
asset IDs or establish visual approval.

## Studio kits in Launcher

Open **Studio kits · Unreal and Unity**. Select a revision by the first
12 digits of its SHA-256. Download its archive or close the editor, choose
Install and select an empty staging directory or the project root.
The launcher verifies each file and refuses to overwrite a populated module.
Receipts stay in GrokReceipts under the full revision hash. Unity imports
Assets on reopening. For Unreal the Launcher updates the primary runtime
module's Build.cs with GrokSocial, PhysicsCore, the portable include path
and exception support. It saves Build.cs.original with the receipt. Select
the project root containing one .uproject and Source/Name/Name.Build.cs.
Ambiguous or unsupported rules stop the installation. An empty folder
stages the kit for manual integration only. The host calls the operations.
To check automatic installation under the studio engine lock run
`python Launcher/Portable/check-install.py --engine <Engine> --id <revision> --output <fresh-folder>`.

For a local Unity kit run
`python Launcher/Portable/check-unity-install.py --unity <Unity.exe> --id <revision> --output <fresh-folder>`
under the same lock. The Launcher installs into a disposable Unity project.
The check verifies receipt hashes after each build, runs the Windows player
and checks the native ARM64 libraries in the IL2CPP APK. Keep the logs and
APK for device testing. A successful build does not prove headset execution.

Import handoff reads a trusted local folder containing Handoff.json and
the corresponding studio archives. It keeps pinned copies in the private
Launcher/Workspace/Kits store. Importing a revision never updates a project.
Agents can run `node Launcher/kits.js list`, `node Launcher/kits.js ingest <folder>`
and `node Launcher/kits.js install <full-sha256> <folder>`. Only use archives
from the trusted producer. The digest detects changes, not authorship.

## Interactive objects

[Interaction.h](Objects/Interaction.h) lifts the focus, inspection and use decisions from
Mars LFG's MJPlayer.cpp and MJRules.cpp (00fb823f) into one C++ runtime.
[Interaction.cs](Objects/Interaction.cs) invokes that runtime through the native plug-in.
Production adoption stays explicit. No game assets or mission code are needed.

Build a Windows x64 kit in PowerShell 7 and run the isolated editor checks:

```powershell
$kit=Join-Path $env:TEMP ("objects-"+[guid]::NewGuid())
$engine='C:/Program Files/Epic Games/UE_5.9/Engine'
$unity='C:/Program Files/Unity/Hub/Editor/6000.3.31f1/Editor/Unity.exe'
./Launcher/Portable/Objects/build.ps1 -Output $kit
& "$engine/Binaries/ThirdParty/Python3/Win64/python.exe" -B Launcher/Portable/Objects/Editors.py --kit $kit --engine $engine --unity $unity --output "$kit/proof"
```

* Unreal 5.9. Include the kit's Include/Interaction.h from a C++20 module. Keep a
  `GrokObjects::Cursor` per player, initialize `GrokObjects::Policy policy{};` and call
  `GrokObjects::Tick(cursor, policy, direct, assisted, input, seconds, charge, toggle)`.
* Unity 6. Copy Assets/GrokObjects with Plugins/x86_64 intact before launching the
  editor. Keep a mutable `Grok.Objects.Cursor` field per hand, start with
  `Grok.Objects.Policy.Defaults` and call
  `cursor.Tick(policy, direct, assisted, input, seconds, charge, toggle)`.
  Use the Android kit below for the ARM64 player.

### Unity 6 Android ARM64 and IL2CPP

Build with the installed Unity NDK and a local nlohmann-json header and license.
Run the player check under the studio engine lock. It reserves the hardware
queue and uses an isolated project. Supply fresh output directories.

```powershell
$include="$engine/Plugins/Runtime/GeoReferencing/Source/ThirdParty/vcpkg-installed/overlay-x64-windows/include"
$android=Join-Path $env:TEMP ("android-"+[guid]::NewGuid())
./Launcher/Portable/android-kit.ps1 -Unity $unity -JsonInclude $include -Output $android
& "$engine/Binaries/ThirdParty/Python3/Win64/python.exe" -B Launcher/Portable/android-check.py --kit $android --unity $unity --output "$android-checked"
```

For a combined editor and player kit append `--windows` followed by the five
checked Windows output directories (Social including Story, Objects,
Greenhouse, Craft, Injury). The checker compares each managed binding, calls
the native plug-ins in the Windows editor, then builds the ARM64 player.
Use only a completed output with Portable.json. It records SHA-256 hashes
of the Unity assets and import settings. Copy just the folders you need under
Assets, keeping their .meta files and both platform plug-in directories.
The probe scene and its tests stay outside those folders. Keep the
nlohmann-json notice with the social runtime. The host supplies scenes, controls
and XR settings. The check inspects the APK's ARM64 binaries and uses a minimal
startup probe. A build alone cannot verify headset loading, controls or performance.

### Adopting several systems together

Use the [social editor rehearsal](Social/README.md#using-both-apis-in-windows-editors)
with the original Windows social kit and Logic checkpoint. Append
`--suite "$android-checked"` to the Editors.py command and select a fresh
output directory. This option needs the combined kit made with --windows.
It verifies the Unity hashes, exercises the five systems in a single Unreal
module, and resumes the Unreal story save in Unity with those same plug-ins.
The injury comparison uses Urban Brawl's header only in the temporary test.

For Unreal use the completed output's Source/GrokSocial as described in the
social reference. Copy the required headers from Include into the consuming
module. UnrealFocus.h uses PhysicsCore. Keep the license and Portable.json
with the revision. For Unity use the checked Android kit's Assets and receipt.
The checkpoint JSON and logs are private rehearsal artifacts. Do not install
them in the production.

Build a Launcher handoff from the two checked outputs with
`python Launcher/Portable/handoff.py --unreal <suite-output> --unity <checked-android-kit> --output <new-folder>`.
Import the resulting folder from Studio kits. The archives exclude test
scenes, editor logs, the APK and the private story save.

### Authoring a production's own interactions

The game owns the object and action identifiers, labels, prerequisites and
effects. No Kind or Verb registration is required. Supply a current ordered
list of offers for the focused object. Each has a unique positive Action ID,
a Block reason (zero when available), Seconds to hold (zero for a tap) and
Reach in metres. IDs can come from any local registry. Keep a Gesture per
hand. Use the resolved hit's Object and Distance even for custom actions.

```cpp
GrokObjects::Offer offers[]={{511,0,1.f,2.f},{712,0,0,2.f}};
auto result=GrokObjects::Choose(hand,hit.Object,hit.Distance,offers,2,selected,input,dt);
```

```cs
var offers=new[]{new Grok.Objects.Offer{Action=511,Seconds=1,Reach=2},
                 new Grok.Objects.Offer{Action=712,Reach=2}};
var result=hand.Choose(hit.Object,hit.Distance,offers,selected,input,dt);
```

Reuse the array between frames. Select zero for the first in-range prompt or
pass the explicit action ID from a menu. Dispatch only a nonzero Effect.
Changing the selection, moving away, withdrawing an offer or setting its
Block reason interrupts effort. The editor tests switch from a search to a
call, then replace the list with a short-range grip and withdraw permission
mid-gesture. The same hold logic drives the built-in Tick presets below.

### Focus and built-in presets

Assign a stable nonzero object ID. Supply fresh visible hits each tick in metres,
converting Unreal centimetres at the boundary. Use the first unobstructed ray
hit or direct hand contact, then an optional swept hit (radius Policy.Sweep).
An empty Hit means no candidate. A locked direct object blocks the wider pass.
For scene queries the kit includes two optional physics adapters:

* Include UnrealFocus.h with Engine and PhysicsCore dependencies. Call
  `GrokObjects::Focus(world, origin, direction, policy, params, describe)`.
  Use world centimetres for the origin and exclude the pawn in params.
  The callback maps a const FHitResult reference to a Hit.
* With Unity's Physics module call `Grok.Objects.Focus.Cast(ray, policy, mask, describe)`.
  Map RaycastHit to Hit in the callback. Include solid scenery and exclude the
  player in the mask. Triggers are ignored.

Both return a single resolved Hit with Distance in metres. Pass it as direct
and leave assisted empty. An unrecognized solid blocks the ray. A clear miss
permits a sphere sweep. For touch, the host may supply its hand contact directly.
Use AboveFeet for reach and Seconds for continuous effort. Host animation, physics,
ownership, inventory, resource spending, localization and persistence stay local.

Show Prompt and Block in the host language. Dispatch only Effect, once, on the
authoritative host. Refresh the object's flags before another hand acts. Inspect
opens a card. Keep supplying the selected object while examining it, then Confirm
or Cancel. Exhibits cannot be taken. Send Step to get up. A hatch requiring a seal
returns Seal first. After the seal animation, recheck the hit and clear NeedsSeal
before requesting Open. Refill returns FillTo for the host to apply.

Press starts a timed action. Send Hold while pressed and Release to interrupt.
With toggle enabled, send Aim on subsequent frames and press again to cancel.
Changing target or losing a required tool discards progress. Use a fresh cursor
on respawn. The editor checks exercise supplied hits and physical box colliders
with a direct hit, an off-axis pickup and a blocking wall. Controller bindings
and scene effects require a production rehearsal.

## Greenhouses

The [greenhouse runtime](Greenhouse/Greenhouse.h) shares the decisions from Mars
LFG's MJColony (Farming, Heat, Prepare) and MJFreight (UpdateWater, WaterAction,
arrival settlement), reviewed at bf241b0d. The host supplies its own calendar,
infrastructure and available stores. The common rules do not grant new cargo.

Build a Windows x64 kit and check it with both editors under the studio engine lock.
The command uses the engine and Unity paths above and a new private output folder.
Use Include in Unreal C++20 or merge Assets into Unity. Leave the tests outside
the project. The native plugin and managed binding must travel together.

```powershell
$farm=Join-Path $env:TEMP ("farm-"+[guid]::NewGuid())
& "$engine/Binaries/ThirdParty/Python3/Win64/python.exe" -B Launcher/Portable/check-runtime.py Greenhouse --engine $engine --unity $unity --output $farm
```

* C++ uses GrokFarm. Unity uses Grok.Farm and Rates.Defaults. Pass zero or one
  for flags. Preview the departing Site before adding incoming infrastructure.
  One circuit supports either housing or crops. Two can serve both. Water is
  the available source count. Farms adds route yield. Nursery adds its bonus.
* During active irrigation call Service with Update and the positive local day.
  The first call starts the clock. Repeating a day cannot repeat a loss. A warning
  permits ShareStore or ShareKitchen once. Prime spends workshop supply first,
  then stores. Apply changes to the same host stocks before the next action.
  Service accounts for elapsed days even if today's requested action is refused.
* For a forecast, copy Irrigation before calling Settle. At handover apply it
  once on the arrival copy, passing the outgoing yield and the first new day.
  It debits the loss and resets outgoing supplies. Add incoming deliveries after
  settlement. The host manages other demands, payments and convoy movement.

## Craft and repair

[Craft.h](Craft/Craft.h) follows MJWorkshop.cpp and the filter sequence in
MJPort.cpp (case 1338). Run the [same isolated check](#greenhouses) with
`Craft` instead of `Greenhouse` and a new output directory. Use GrokCraft
in Unreal or Grok.Craft in Unity.

Give each resource one Slot with Available, Consume and Produce in whole units.
The host keeps fractional quantities. For the seven source jobs populate
Stock.Count slots and call Recipe to fill costs and outputs for the job. In
order these are milling, casting, assembling a filter, refitting, upgrading
the cutter, packing air and packing meals. For another production use its own
stock indices and recipe rows. Use Effect.None for ordinary transformations.

Call Craft (Unity Bench.Make) with preview enabled to quote the current bill.
A refusal leaves all stocks unchanged. A missing component returns its slot.
Set Equipment.Away when the vehicle is dispatched. Refitting resets Wear and
installs a long-life filter. An unworn installed filter cannot be replaced.

For delegated work persist the Order with the worker and supply the same recipe
and current balances to Bench (Unity Bench.Work) each turn. Job zero releases
the worker. Work accumulates to one, then uses the same transaction as a manual
action. A missing part leaves the job assigned and resets the effort. A completed
job clears the assignment even when the time step covers multiple shifts. The
host maps each successful balance change back to its own shared inventory.

## Injuries and recovery

Run check-runtime.py Injury with the same editor paths as Greenhouse. The
test compares 16,900 combinations with Urban Brawl's NeutralState.h in a
temporary Unreal module. Only Injury.h ships in Include. In Unity copy
Assets/GrokInjury and use Grok.Injury. Both bindings use the same C++ rules.

Start a fresh Round per fight. Aggregate stun and physical damage for the
frame into one Impact and call Resolve with Rules.Defaults in Unity or
GrokInjury::Rules{} in C++. Stun beyond the limit becomes physical damage.
Use Withdraw once to remove a fighter, Critical for a physical knockout,
and Pace and Cycle as multipliers on unmodified movement and action times.
The host owns hit detection, rescues and which outcomes count in a career.

Persist Career separately. Pass a confirmed wrist injury to RecordWrist.
Apply Modifiers to the base reload time and skill window. For a clinic visit
supply the current year, the selected replacement's first year and fee,
whether it is listed for this character, whether the fighter is available
and whether they are committed to an event. Use GrokInjury::Visit in Unreal
to disambiguate the name. Call Clinic with confirm false for a quote. If the
price or selection changes, show a fresh quote before confirming. Pass the
current funds and eligibility at confirmation. Only Installed debits credits
and ends the penalty. Persist the balance and the fitted hand together.

## Producer API

Pass a Node Buffer and explicit provenance to `companion`. Write the bytes
unchanged and serialize the returned manifest with `JSON.stringify`.

```js
const {companion,verify}=require('./Launcher/Portable');
const manifest=companion({
  id,bytes,format:'glb',tool,version,recipe,parameters,sources,
  artDirectionRef,catalogId:null,
  destruction:{destructible:true,materialClass:'glass',hp:25,
    fractureProfile:'laminated-panel',debrisAssetId:null}
});
verify(bytes,manifest);
```

Use a stable filename stem, a version string, JSON parameters and an array of
source reference strings. Keep `catalogId` null for an unregistered asset.
The direction reference identifies the actual source edition or preset.
The profile and hit points above illustrate the API. The game owns its
profile registry and balancing. This module never publishes a download.

## Coordinates

`grok.portable/1` uses centimetres with X forward, Y left and Z up for studio
coordinates. `model` describes the native file. Keep source-specific values
inside `provenance.parameters` in their declared frames, including recipe
joint settings and package slot fits.

| Frame | Point in that frame |
| --- | --- |
| Studio from native glTF metres (x,y,z) | (100z, 100x, 100y) cm |
| UE 5.9 from studio (X,Y,Z) | (X, −Y, Z) cm |
| Unity 6 / PICO from studio (X,Y,Z) | (−Y, Z, X) / 100 m |

`enginePoint([X,Y,Z], 'unreal')` and `enginePoint([X,Y,Z], 'unity')` convert
studio positions. Apply transform changes once. For example, a LevelDesign
slot fit already maps the native scene to package metres before its yaw and
translation. Apply that fit directly to the native mesh in the package frame.
For engine-native importers that already convert the mesh, convert only the
remaining sidecar coordinates. A hand-written mesh adapter must also account
for reversed winding under handedness changes and transform bind poses,
normals, tangents and animation in the same basis.

This contract accepts only GLB with embedded buffers and images.

## Chaos handoff

Omitting `destruction` creates an inert block. Explicit settings must supply all
five fields in [the shared schema](destruction.schema.json). Inert models use
zero hp and null profile and debris ID. For breakable models, the importer
must resolve the material class and fracture profile, apply the game's hp
policy and resolve any non-null debris ID. Null debris uses the profile's own
fragments. Reject unresolved dependencies before approving the import.
The companion does not create an Unreal Geometry Collection or prescribe an
hp to Chaos strain conversion. Validate an actual break and collision response
in the consuming game before signing off.

Run `node --test Launcher/Portable/test.js` for contract checks.

### Unreal dependency check

For a destructible pair, run
`node Launcher/Portable/chaos.js path/to/<id>.json project-registry.json`.
The project supplies an export with schema `grok.chaos-registry/1`.
Each key in `profiles` is a fracture profile ID. Each profile holds
`materialClasses` (an array of supported classes) and `collections`
(a map from the model's SHA-256 to its Unreal Geometry Collection object path).
The optional top-level `debris` maps Catalogue IDs to Unreal object paths.
See [the fixture](test-chaos.js) for an example.

A successful binding means the snapshot includes compatible dependencies for
these exact bytes. The game must still load the referenced objects, apply its
damage policy and test the break in Unreal. Run
`node --test Launcher/Portable/test.js Launcher/Portable/test-chaos.js` for both suites.
