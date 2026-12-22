# -*- coding: utf-8 -*-
"""python -m recette <commande> [--voix ID] [--travail DOSSIER] [--essai]   (depuis Tools/Characters/VoiceForge)

Commandes :
  standard                      le standard v02 (JSON)
  preparer                      une fois : telecharge le modele de transcription (faster-whisper small.en) ; ensuite hors ligne
  etat [--voix ID]              les etapes faites / a faire (toutes les voix connues sans --voix)
  definir --voix ID --description "Female voice, ..." [--description-fr ..] [--nom-court ..] [--accent ..]
          [--candidats 5 | --candidats 20101,20102] [--plage-f0 180,240] [--source VM-...-01] [--remplacer]
  graines | choisir_graine [--seed N] | segments | choisir_segments [--prise 3=2 ...] [--auto] | maitre
  | choisir_invite [--segment N] [--auto] | test_capacite | fiche | comparer      une etape
  nouvelle_voix --voix ID [--jusqua ETAPE]    tout, reprenable ; la voix finit au catalogue, etat echantillon

  --essai   verifie les entrees et dit ce qui serait produit, sans charger de modele ni toucher au GPU.
  --auto    (choisir_segments, choisir_invite) remet le choix automatique au lieu de garder un choix manuel.
Chaque etape se relance d'elle-meme dans le bon interprete (GPU : .venv Qwen ; mesures : moteur/.venv-mesure).
La derniere ligne est toujours « RESULTAT {json} » (l'interface la lit). Codes : 0 ok, 2 erreur lisible, 3 memoire video pleine.
"""
import argparse
import json
import sys
import traceback

from . import standard as S


def _sortie(o, code=0):
    print("RESULTAT " + json.dumps(o, ensure_ascii=False, default=str), flush=True)
    sys.exit(code)


def main(argv=None):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:  # noqa: BLE001
        pass
    ap = argparse.ArgumentParser(prog="python -m recette", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter, add_help=False)
    ap.add_argument("commande", nargs="?")
    ap.add_argument("--aide", "-h", "--help", action="store_true")
    ap.add_argument("--voix"); ap.add_argument("--travail"); ap.add_argument("--essai", action="store_true")
    ap.add_argument("--seed", type=int); ap.add_argument("--segment", type=int); ap.add_argument("--prise", nargs="+"); ap.add_argument("--auto", action="store_true")
    ap.add_argument("--jusqua")
    ap.add_argument("--description"); ap.add_argument("--description-fr"); ap.add_argument("--nom-court"); ap.add_argument("--accent", default="North American")
    ap.add_argument("--candidats"); ap.add_argument("--plage-f0"); ap.add_argument("--source"); ap.add_argument("--remplacer", action="store_true")
    a = ap.parse_args(argv)
    if a.aide or not a.commande:
        print(__doc__); return
    from .voix import ErreurRecette, Voix, definir, lister
    from . import chaine as C
    try:
        if a.commande == "standard":
            _sortie(S.en_dict())
        if a.commande == "preparer":
            from . import chaine as C_
            if not C_.capable("mesure"):
                code, _t, res = C_._sous_processus([str(S.PYTHON_MESURE), "-m", "recette", "preparer"])
                _sortie(res or dict(ok=code == 0), code)
            from .mesure import preparer
            _sortie(preparer())
        if a.commande == "etat":
            ids = [a.voix] if a.voix else lister(a.travail)
            out = []
            for i in ids:
                v = Voix(i, a.travail)
                out.append(C.resume(v) if a.voix else dict(id=i, definie=v.existe, etat_catalogue=v.etat_catalogue(), etapes=C.etat(v) if v.existe else [],
                                                            nom_court=(v.d or {}).get("nom_court") or ((v.fiche() or {}).get("nom_court")), source=v.source))
            if not a.voix:
                for o in out:
                    print(o["id"], o.get("etat_catalogue") or "-", "".join("x" if e["faite"] else "." for e in o["etapes"]))
            _sortie(out[0] if a.voix else out)
        if not a.voix:
            raise ErreurRecette("--voix ID est exige")
        if a.commande == "definir":
            cands = None
            if a.candidats:
                cands = [int(x) for x in a.candidats.split(",")] if "," in a.candidats else None
                if cands is None:
                    from .voix import seeds_candidats
                    cands = seeds_candidats(a.voix, int(a.candidats))
            plage = [float(x) for x in a.plage_f0.split(",")] if a.plage_f0 else None
            d = definir(a.voix, a.description, a.description_fr, a.nom_court, a.accent, cands, a.source, plage, a.travail, a.remplacer)
            print(f"{a.voix} definie : {d.get('description', '')[:90]}")
            _sortie(d)
        if a.commande == "nouvelle_voix":
            r = C.nouvelle_voix(a.voix, a.travail, essai=a.essai, jusqua=a.jusqua)
            _sortie(r, 0 if (r.get("fini") or a.essai or a.jusqua) and not r.get("erreur") else 2)
        options = {}
        if a.seed is not None: options["seed"] = a.seed
        if a.segment is not None: options["segment"] = a.segment
        if a.prise: options["prises"] = dict(x.split("=", 1) for x in a.prise)
        if a.auto and a.commande in ("choisir_segments", "choisir_invite"): options["garder"] = False
        r = C.executer(a.commande, a.voix, a.travail, essai=a.essai, options=options)
        if a.essai:
            p = r["plan"]
            print(f"[essai] {a.commande} {a.voix} : {'deja faite' if r['deja_faite'] else 'a faire'} ; {'pret' if r['pret'] else 'PAS PRET'}")
            for m in p.get("manque", []):
                print("  manque :", m)
            if p.get("sautee"):
                print("  sautee :", p["sautee"])
            print(f"  produirait {len(p.get('sorties', []))} fichier(s), dont {sum(1 for s in p.get('sorties', []) if s['existe'])} deja la")
            print("  commande :", r["commande"])
        _sortie(r)
    except ErreurRecette as e:
        print("ERREUR", e, flush=True)
        _sortie(dict(ok=False, erreur=str(e)), 2)
    except C.ErreurEtape as e:
        _sortie(dict(ok=False, erreur=str(e), oom=e.oom), 3 if e.oom else 1)
    except SystemExit:
        raise
    except BaseException as e:  # noqa: BLE001
        texte = traceback.format_exc()
        print(texte, flush=True)
        oom = "out of memory" in texte.lower()
        _sortie(dict(ok=False, erreur=f"{type(e).__name__}: {e}"[:500], oom=oom), 3 if oom else 1)


if __name__ == "__main__":
    main()
