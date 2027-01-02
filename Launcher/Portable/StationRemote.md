# The Sword · Unreal

Launch the game with a private directory per process. Use an absolute path and keep the space after `-stationRemote`. The Unreal offscreen renderer keeps the image available without a desktop window, keyboard capture or mouse lock.

```text
/Game/Alley/Retours -stationRemote "C:\Sword\session" -RenderOffscreen -windowed -ResX=1280 -ResY=720 -nosplash -muteaudio -unattended
```

Put the game's startup map first. Otherwise Unreal interprets the session folder as a map. Use `/Game/Alley/Retours` for Underground Trash Life, `/Engine/Maps/Entry` for Urban Brawl and `/Game/Maps/Site` for Mars LFG.

For an editor build use `UnrealEditor.exe "<project>.uproject" -game` followed by the same arguments. Use a test profile and an empty session directory. The mailbox does not sandbox game saves. Play can change the current save. Without `-stationRemote`, the module registers no input callback and the original focus rules apply.

## One batch at a time

Wait for the previous batch. Remove the old `done.txt`, write the whole batch in UTF-8 to a temporary file, close it and rename it to `input.txt` in the session directory. The game consumes it once. Read `done.txt` for `ok` and camera state or `error` and a reason. Leave the game running and send another batch whenever needed.

```text
shot before
0.2 Enter
0.5
1 W LeftShift
0.4 ~4,-2
0.2 E +interact
0.5
shot after
```

* Each duration is in real seconds. The remaining tokens specify all keys held together. A duration alone releases them. Insert a release between successive taps of the same key.
* Use letters, `Digit1`, `UpArrow`, `DownArrow`, `LeftArrow`, `RightArrow`, `Space`, `Tab`, `Escape`, `LeftCtrl` and other supported key names. Bindings belong to the game.
* `!L` and `!R` hold mouse buttons. `~dx,dy` sends relative look input each game frame. The result depends on frame rate and sensitivity. Use keyboard navigation for menus.
* `shot name` writes `name.png` including the interface. A bare `shot` writes `shot.png`. Use a simple filename without spaces. A capture releases held keys.
* `+name` marks an action that should make a sound. It sends no input.
* `quit` ends the game. Use a final separate batch after checking the last capture.

The Unreal adapter shares the file protocol with Station Invaders. The fields following `ok` describe the running game and can differ between engines.

## First actions

Start with `shot title` and choose the next batch from the image. Saved progress and frame rate can change the starting point and timing.

| Game | Navigation tested in Unreal Editor 5.9 with -game and -RenderOffscreen |
| --- | --- |
| Underground Trash Life | Enter to search the bins, Enter to wear the jacket. Walk toward the bench with W and A, Tab for the phone, E to answer when prompted. |
| Urban Brawl | Enter for 3v3, W LeftShift to sprint, !L to fire, E to shove. |
| Mars LFG | Enter past the intro, Enter for New game, LeftArrow then Enter for Exploration. Escape closes the Comp, Tab reopens it. Approach the hatch and press E when prompted. |

Start with small look commands such as `0.15 ~2,0` and take another shot. Mars turns much faster than UTL at the same input.

## Sound

Listen to every session. `-muteaudio` replaces `-nosound`: Unreal mixes normally and zeroes the output after the main submix, so the speakers stay silent. The game log confirms it with "Audio output will be muted". `-nosound` still works when sound is not wanted. Shipping builds and builds made before this feature do not record.

The session folder receives `audio.wav` (32-bit float stereo, about 23 MB per minute) and `audio-timeline.tsv` (seconds, kind, batch, detail) with inputs, screenshots and the sounds the engine starts.

```powershell
node Tools/Jukebox/listen-session.js "C:\Sword\session"
```

Read `audio-report.md` in the same folder; `audio-report.json` holds the same data. The command works during play, on the audio flushed so far, or after `quit`. `--no-models` skips speech and sound tags. Install the models once with `Integrations/AudioSense/install.ps1`.

* Hold still for a few seconds in each new place so the ambience can be heard.
* Mark actions that should sound, such as `0.2 !L +attack`, leave a pause after each and repeat them. In a busy fight other sounds can pass for a response; the report gives that chance rate.
* Check each finding against the nearest screenshot before reporting it. A silent menu may be intended.
* Report missing, broken or badly balanced sound. Leave musical taste to a human listener. See [the method](../../Tools/Jukebox/RECIPE.md#listening-to-a-play-session).

Station Invaders (Unity, Windows player) records the same files whenever it is launched with `-stationRemote`. Its adapter was tested in a small standalone Unity player, not yet in a full Station Invaders build.
