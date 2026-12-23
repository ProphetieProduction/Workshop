# The Workshop

> **This is a work in progress.** It is not a product and it is not finished. It is a workshop built in the open, by one human and a crew of AI agents, mostly for the fun of making it. Things break, change and get rebuilt while we use them. Poke around, use whatever helps for noncommercial purposes, and do not expect polish.

The Workshop is the part of the Grok Engine that [Prophétie Production](https://prophetieproduction.com) uses to make games with a team of AI bots: one shared work list, one web room to watch the work happen, and a set of tools for the assets.

It is plain Node.js with no dependencies, no accounts and no keys required. Everything runs on your own machine.

## What is inside

| Folder | What it is |
|---|---|
| `Workshop/Interface/` | The web room and its server (`serveur.js`, port 48000): the room, the work list, the rules binder, the music player. |
| `Workshop/Core/` | The core library: the SQLite task database, the rules binder, task states, the dispatcher, path and settings handling, and the checks (`verif-public.js`, `verif-gardes.js`, ...). |
| `Workshop/Chantier/` | The character home: one place to open a character and move between the character tools. |
| `Workshop/Review/` | A small offline desk to review a proposal for one asset. |
| `Tools/Catalogue/TriCatalogue/` | Sort a catalogue of assets (models, sounds, animations, clothes) and send each item to the right tool. |
| `Tools/Characters/SoulForge/` | Make a character from a catalogue model and make it unique. |
| `Tools/Characters/VoiceForge/` | A voice lab: shape a voice, try it, save it to the catalogue. |
| `Tools/Characters/CrazyThreads/` | Turn photos into tagged clothing pieces, build a wardrobe and try outfits on a mannequin. |
| `Tools/Characters/PerfectMotion/` | Fix an animation on the model of your choice. |
| `Tools/Characters/BarberShop/` | A placeholder for a future hair tool. |
| `Tools/Audio/Jukebox/` | A music library with prompt sheets and optional generators. |
| `Tools/Props/` | Build and check hard-surface props from recipes. |
| `Tools/Vehicles/Garage/` | Notes for a future vehicle tool. |

Some folder and file names are in the studio's working language. The interface is English by default and can switch to a second language.

## Run it

You need [Node.js](https://nodejs.org) 24 or newer (the task database uses the built-in `node:sqlite`).

```
node Workshop/Interface/serveur.js
```

Then open http://127.0.0.1:48000. Set `WORKSHOP_PORT` to use another port.

With no configuration, the Workshop starts empty: on the first start it creates its own SQLite database in `Workshop/data/`, with no tasks and no settings. That folder is created by the program and ignored by git, so a fresh clone starts clean. Nothing from the studio's own database is included in this repository.

## Your own settings

The program ships with no installation data: no names, no layout, no records. Your settings live outside the program and are never committed.

1. Create a folder for your data and put a `workshop.json` in it. Point `WORKSHOP_CONFIG` to that file, or use `Databases/Taches/workshop.json` at the root of the repository.
2. `workshop.json` can set: `racine`, `donnees`, `classeur`, `projets`, `catalogue`, `cles`, `scene`, `port`, `outils`, `postes`, `fuseau`. Relative paths are relative to the repository root.
3. Any other setting is read from `<name>.json` in the same folder, and is empty by default. Examples: `responsablePaliers`, `bots_texte`, `acteurs`, `gardes`, `observateur`, `sectionsParDefaut`, `personnages`, `verif-public`.
4. A scene layout is a `postes.js` file in the same folder. The default is the neutral `Workshop/Interface/postes.js`. Extra translations go in `langue/<code>.json` in the same folder.

Dates are written in your machine's time zone. To use another one, set the `WORKSHOP_TIMEZONE` environment variable or `fuseau` in `workshop.json` (an IANA name such as `Europe/London`).

Keys and tokens belong in `.keys/` at the root of the repository. That folder is ignored by git.

## Tests

```
node Workshop/Core/lancer-tests.js
```

Every test builds its own data in a temporary folder. Some tests also need software that is not part of this repository (Chrome, Blender), and a few expect files from the studio's own projects, so they can fail on a fresh clone.

`node Workshop/Core/verif-public.js <file or folder>` checks that a text is fit to be published.

## License

[PolyForm Noncommercial 1.0.0](LICENSE). Copyright (c) 2026 Steve Martineau.
You may read, use and share the Workshop for noncommercial purposes.
Any commercial use, including selling copies, needs written permission from Steve Martineau.
