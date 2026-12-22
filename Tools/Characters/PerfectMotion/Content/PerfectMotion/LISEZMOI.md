# Perfect Motion — outil Unreal (validation)

Pas le jeu Prophetie. Outil Workshop : valider **motions**, **s’habiller**, **entrer en voiture**.

## Ouvrir

Double-clic :

`%USERPROFILE%\Desktop\Grok\Grok_Engine\Tools\Characters\PerfectMotion\PerfectMotion.uproject`

Puis **Play** — `Lvl_PerfectMotion` est la map de démarrage.

## Touches

| Touche | Action |
|---|---|
| WASD | Marcher / conduire |
| Maj | Courir |
| F / E | Entrer / sortir La Vieille |
| T | S’habiller / corps seul |
| G | Cycle motion idle → walk → run |
| Espace | Sauter |

## Setup (si besoin)

```text
UnrealEditor-Cmd.exe PerfectMotion.uproject -ExecutePythonScript="Scripts/setup_perfect_motion.py" -unattended
```

Smoke-check : `Scripts/validate_perfect_motion.py` (chemin absolu du script).

L’atelier HTML (correction d’animations) reste dans ce même dossier Workshop (`page.html` / `module.js`) — autre surface du même outil.
