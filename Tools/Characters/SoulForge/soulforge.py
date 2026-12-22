# -*- coding: utf-8 -*-
"""soulforge.py : la ligne de commande de SoulForge. Une sous-commande par geste ; chacune appelle la fonction de
soulforge_lib.py que la page appelle aussi (par module.js). Bibliothèque standard seulement.

Python à utiliser sur ce PC (« python » seul est le faux Python du Microsoft Store) :
  "C:\\Program Files\\Epic Games\\UE_5.9\\Engine\\Binaries\\ThirdParty\\Python3\\Win64\\python.exe" -X utf8 Tools\\Characters\\SoulForge\\soulforge.py <geste> ... [--json]

Gestes :
  gestes                          la table des gestes (fonction, sous-commande, route HTTP, écrit ou non, utilisé par la page)
  liste                           les personnages, et les dossiers de l'ancienne organisation (anciens)
  etat <Prénom>                   les huit étapes et la progression
  suivante <Prénom>               la prochaine étape à faire (alias : etape-suivante)
  creer <Prénom>                  un personnage neuf, fabriqué par le code
  fiche <Prénom>                  la fiche découpée ; --ecrire avec --version et --texte-fichier (ou --entree) : l'enregistrer
  stats <Prénom>                  les stats ; --ecrire avec --version et --donnees-fichier (ou --entree) : les enregistrer
  preuves <Prénom> <étape>        ce qui prouve l'étape
  valider <Prénom> <étape>        le oui de Steve dans statut.json
  retirer <Prénom> <étape>        retirer ce oui
  ouvrir <Prénom>                 ouvrir le corps dans SoulForge (Unreal)
  suivi <Prénom>                  heures de corps.json et controle.png, Unreal ouvert ou non
  structure                       ce qu'est un personnage, décrit par le code

Options communes :
  --json             un seul objet JSON sur une ligne (le même que l'API HTTP : { ok: true, ... } ou { ok: false, erreur, code, vars, statut })
  --origine page|cli qui appelle (noté dans SOULFORGE_TRACE) ; module.js passe « page »
  --entree <f|->     un objet JSON (fichier, ou - pour l'entrée standard) qui donne les champs d'entrée (prenom, etape, version, texte, donnees)

Codes de sortie : 0 fait ; 1 refusé ou erreur (l'objet dit pourquoi) ; 2 mauvaise commande.
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import soulforge_lib as L  # noqa: E402

ALIAS = {"etape-suivante": "suivante"}


def table_texte():
    l = ["%-20s %-16s %-16s %-6s %s" % ("fonction", "commande", "route HTTP", "écrit", "page")]
    for g in L.GESTES:
        l.append("%-20s %-16s %-16s %-6s %s" % (g["fonction"], g["commande"], g["route"], "oui" if g["ecrit"] else "non", "oui" if g["page"] else "non"))
    return "\n".join(l)


def main(argv):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass
    p = argparse.ArgumentParser(prog="soulforge.py", description="SoulForge : un geste par sous-commande.", add_help=True)
    p.add_argument("geste")
    p.add_argument("prenom", nargs="?")
    p.add_argument("etape", nargs="?")
    p.add_argument("--json", action="store_true")
    p.add_argument("--origine", choices=["page", "cli"], default="cli")
    p.add_argument("--entree")
    p.add_argument("--ecrire", action="store_true")
    p.add_argument("--version")
    p.add_argument("--texte-fichier")
    p.add_argument("--donnees-fichier")
    try:
        a = p.parse_args(argv[1:])
    except SystemExit as e:
        return 2 if e.code else 0
    geste = ALIAS.get(a.geste, a.geste)
    if geste == "gestes":
        print(json.dumps({"ok": True, "gestes": L.GESTES}, ensure_ascii=False) if a.json else table_texte())
        return 0
    cmd = geste + (" --ecrire" if a.ecrire else "")
    g = next((x for x in L.GESTES if x["commande"] == cmd), None)
    if not g:
        print("Geste inconnu : %s (soulforge.py gestes donne la liste)" % cmd, file=sys.stderr)
        return 2
    entree = {}
    if a.entree:
        brut = sys.stdin.read() if a.entree == "-" else open(a.entree, encoding="utf-8-sig").read()
        try:
            entree = json.loads(brut) if brut.strip() else {}
        except ValueError as e:
            print("--entree : JSON invalide (%s)" % e, file=sys.stderr)
            return 2
        if not isinstance(entree, dict):
            print("--entree : un objet JSON est attendu", file=sys.stderr)
            return 2
    for k in ("prenom", "etape", "version"):
        if getattr(a, k) is not None:
            entree[k] = getattr(a, k)
    if a.texte_fichier:
        with open(a.texte_fichier, "rb") as h:
            entree["texte"] = h.read().decode("utf-8")
    if a.donnees_fichier:
        with open(a.donnees_fichier, encoding="utf-8-sig") as h:
            entree["donnees"] = json.load(h)
    statut, o = L.executer(g["fonction"], entree, a.origine)
    print(L.en_json(o) if a.json else L.en_json(o, indent=2))
    return 0 if o.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
