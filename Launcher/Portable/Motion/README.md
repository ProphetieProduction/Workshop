# Perfect Motion · portable filter

The production chooses its engine. Run `node verify.mjs` in an exported kit with Node.js 22 or newer.
The walk preset describes the selected conditions. The demonstration uses a level surface.
The package contains rules, a rig description and tests. Character meshes and motion clips stay in the studio.

## Native host

Include `Filter.h` with C++17. Use `GrokMotion::Limits::Resolve(features, fatigue)` for the body's
load, pain, available hands and energy. Keep a separate `GrokMotion::Response` per actor.
Call `Advance(limits, surfaceIce, grounded, deltaSeconds)`, then `Drive(response.Ice, response.Fatigue, limits.Pace())`.
Multiply the host's baseline friction, braking, acceleration, speed and animation rate by the corresponding outputs.
The Unreal reference uses centimetres internally and converts its measurements at the boundary.

## Web host

Pass the bytes of `filter.wasm` to `await createFilter(bytes)` from `filter.mjs`.
Call `state = update({...parameters(preset), dt, speed, ...sensors}, state)` for each frame.
Keep state per actor and start with undefined. Use a fresh state for a bypass or new study.
To rebuild the checked-in binary, set CLANGXX to a clang++ executable with wasm32 and LLD, then run `node build.js`.

## Measurements and outputs

Distances are metres and speeds are metres per second. Fatigue and ice range from zero to one.
Preset percentages are divided by 100 by the adapter. Feature flags use the bit values in Filter.h.
Body 0 and 1 correspond to the model order in reference-rig.json. Each joint entry is a name and a zero-based parent index.
The root uses -1. Each mesh supplies its own rest pose.

The host measures rise above the support plane, the upward component of the normal, stairs,
and distance to a facing wall (negative when absent). It supplies grounded, armed, forward intent,
vertical speed, breathing phase in [-1,1] and step blend in [0,1]. The fixed obstacle on the
inspection stage is a test fixture. In a production, sample the actual world.
Hands is a bit mask (1 left, 2 right). Lean and tilt are radians. Lower, upper, neck and head pitch
are degrees. Lift and reach are offsets in metres. The catch and wallRun outputs indicate eligibility.
The host must confirm collision geometry and contact, solve joints and apply transitions.
