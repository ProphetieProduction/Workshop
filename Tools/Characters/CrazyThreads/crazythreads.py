# -*- coding: utf-8 -*-
"""crazythreads.py : la ligne de commande de CrazyThreads. Une sous-commande par geste.
La page (serveur.js) et le bot appellent les mêmes fonctions de crazythreads_lib.py.

Python d'Unreal 5.9 :
  "C:\\Program Files\\Epic Games\\UE_5.9\\Engine\\Binaries\\ThirdParty\\Python3\\Win64\\python.exe" -X utf8 Tools\\Characters\\CrazyThreads\\crazythreads.py <geste> --json --entree -

Codes : 0 fait ; 1 refusé ; 2 mauvaise commande.
--origine page|cli|tri   --ordre-de-steve « ses mots » pour valider et retirer (cli seulement ; la page et le tri sont Steve).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import crazythreads_lib as L  # noqa: E402  (déclare le type et les gestes)
import entree_catalogue as E  # noqa: E402


def main(argv):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass
    args = list(argv[1:])
    veut_json = "--json" in args
    origine, ordre, entree_f = "cli", "", None
    reste = []
    i = 0
    while i < len(args):
        a = args[i]
        if a == "--json":
            i += 1
        elif a == "--origine" and i + 1 < len(args):
            origine = args[i + 1]
            i += 2
        elif a == "--ordre-de-steve" and i + 1 < len(args):
            ordre = args[i + 1]
            i += 2
        elif a == "--entree" and i + 1 < len(args):
            entree_f = args[i + 1]
            i += 2
        else:
            reste.append(a)
            i += 1
    if not reste:
        print("usage : crazythreads.py <geste> [--json] [--origine page|cli|tri] [--ordre-de-steve texte] [--entree fichier|-]", file=sys.stderr)
        return 2
    geste = reste[0]
    if geste == "detecter":
        geste = "segmenter"
    if geste == "gestes":
        print(json.dumps({"ok": True, "gestes": E.GESTES}, ensure_ascii=False) if veut_json else "\n".join(
            "%s\t%s" % (g["commande"], g["fonction"]) for g in E.GESTES))
        return 0
    g = next((x for x in E.GESTES if x["commande"] == geste or x["fonction"] == geste), None)
    if not g:
        print("geste inconnu : %s" % geste, file=sys.stderr)
        return 2
    entree = {}
    if entree_f:
        brut = sys.stdin.read() if entree_f == "-" else open(entree_f, encoding="utf-8-sig").read()
        try:
            entree = json.loads(brut) if brut.strip() else {}
        except ValueError as e:
            print("--entree : JSON invalide (%s)" % e, file=sys.stderr)
            return 2
        if not isinstance(entree, dict):
            print("--entree : un objet JSON est attendu", file=sys.stderr)
            return 2
    statut, o = E.executer(g["fonction"], entree, origine, ordre)
    print(E.en_json(o) if veut_json else E.en_json(o, indent=2))
    return 0 if o.get("ok") else (1 if statut < 500 else 1)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
