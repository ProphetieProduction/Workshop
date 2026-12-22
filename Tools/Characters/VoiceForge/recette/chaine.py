# -*- coding: utf-8 -*-
"""Le registre des etapes et leur execution : une etape dans le bon interprete (GPU : .venv Qwen ; mesures : moteur/.venv-mesure),
l'essai (--essai : verifie les entrees, dit ce qui serait produit, ne charge aucun modele), et nouvelle_voix qui enchaine tout :
reprenable (saute ce qui est deja fait et a jour), relance une etape GPU qui manque de memoire video (comme l'ancien pilote),
puis la voix est rangee au catalogue a l'etat echantillon."""
import importlib.util
import json
import os
import subprocess
import sys
import time
from pathlib import Path

from . import standard as S
sys.path.insert(0, str(S.ENGINE / "Workshop" / "Core"))
from materiel import reserve
from . import choix as C
from . import comparer as K
from . import fiche as F
from . import generation as G
from .voix import ErreurRecette, Voix

# etape -> (plan, fait, faire(v, **options))
REGISTRE = {
    "graines": (G.plan_graines, G.fait_graines, G.graines),
    "choisir_graine": (C.plan_choisir_graine, C.fait_choisir_graine, C.choisir_graine),
    "segments": (G.plan_segments, G.fait_segments, G.segments),
    "choisir_segments": (C.plan_choisir_segments, C.fait_choisir_segments, C.choisir_segments),
    "maitre": (G.plan_maitre, G.fait_maitre, G.maitre),
    "choisir_invite": (C.plan_choisir_invite, C.fait_choisir_invite, C.choisir_invite),
    "test_capacite": (G.plan_test, G.fait_test, G.test_capacite),
    "fiche": (F.plan_fiche, F.fait_fiche, F.fiche),
    "comparer": (K.plan_comparer, lambda v: (v.dossier / "comparer.json").exists(), K.comparer),
}
ECRIT_AU_CATALOGUE = ("segments", "maitre", "test_capacite", "fiche")
OOM = ("out of memory", "outofmemoryerror", "cuda error: out of memory")


def etat(v):
    """Chaque etape : faite ? (rien n'est charge ; rapide, pour l'interface)."""
    out = []
    for e, _t, nom in S.ETAPES:
        try:
            fait = bool(REGISTRE[e][1](v))
        except Exception as x:  # noqa: BLE001  (une analyse illisible = a refaire, pas une panne)
            fait = False
            nom = f"{nom} ({type(x).__name__})"
        out.append(dict(etape=e, type=S.TYPE_ETAPE[e], nom=nom, faite=fait))
    return out


def resume(v):
    """Ce que l'interface montre d'une voix : definition, etat des etapes, choix, fichiers a ecouter."""
    from .voix import lire_json
    d = v.d or {}
    g = lire_json(v.dossier / "analyse-graines.json") or {}
    cg = lire_json(v.dossier / "choix-graine.json") or {}
    seg = lire_json(v.dossier / "analyse-segments.json") or {}
    son = lire_json(v.dossier / "analyse-sondage.json") or {}
    cmp_ = lire_json(v.dossier / "comparer.json") or {}
    f = v.fiche() or {}
    candidates = []
    for s in v.candidats():
        m = next((c for c in g.get("candidates", []) if c.get("seed") == s), {})
        candidates.append(dict(seed=s, fichier=str(v.candidate(s)) if v.candidate(s).exists() else None, retenue=(s == v.seed()),
                               wer=m.get("wer"), f0=m.get("f0"), syll_s=m.get("syll_s"), duree_s=m.get("duree_s"), sim_max=m.get("sim_max"), rejets=m.get("rejets")))
    prises = [dict(n=p["n"], k=p["k"], fichier=str(v.segment(p["n"], p["k"])), wer=p.get("wer"), sim_graine=p.get("sim_graine"), syll_s=p.get("syll_s"),
                   rejets=p.get("rejets"), choisie=(v.choix_segments() or {}).get(str(p["n"])) == p["k"]) for p in seg.get("prises", [])]
    return dict(id=v.id, definie=v.existe, definition=d, travail=str(v.dossier), catalogue=str(v.catalogue), etat_catalogue=f.get("etat"),
                intouchable=f.get("etat") in S.ETATS_INTOUCHABLES, etapes=etat(v), seed=v.seed(), choix_graine=cg.get("par"), plage_f0=v.plage_f0() if v.existe else None,
                candidates=candidates, prises=prises, choix_segments=v.choix_segments(), choix_invite=v.choix_invite(),
                sondage=son.get("sondage", []), invites=[str(v.invite(n)) for n in range(1, S.SEGMENTS_MAITRE + 1) if v.invite(n).exists()],
                maitre=str(v.maitre()) if v.maitre().exists() else None, ecoute=str(v.ecoute()) if v.ecoute().exists() else None,
                graine=str(v.graine_catalogue()) if v.graine_catalogue().exists() else None,
                comparer=dict(plus_proche=cmp_.get("plus_proche"), similarite=cmp_.get("similarite_plus_proche"), trop_proches=cmp_.get("trop_proches", [])) if cmp_ else None,
                journal=v.journal())


# ---------------------------------------------------------------- interpretes
def capable(type_):
    if type_ == "gpu":
        return importlib.util.find_spec("qwen_tts") is not None and importlib.util.find_spec("torch") is not None
    if type_ == "mesure":
        return all(importlib.util.find_spec(m) is not None for m in ("resemblyzer", "faster_whisper", "librosa", "soundfile"))
    return True


def python_pour(type_):
    return S.PYTHON_GPU if type_ == "gpu" else S.PYTHON_MESURE


def commande(etape, vid, travail=None, options=None):
    """La ligne qui lance une etape dans son interprete (depuis le dossier VoiceForge)."""
    c = [str(python_pour(S.TYPE_ETAPE.get(etape, "mesure"))), "-m", "recette", etape, "--voix", vid]
    if travail:
        c += ["--travail", str(travail)]
    for k, x in (options or {}).items():
        if k == "garder":
            if x is False:
                c.append("--auto")
            continue
        if x is None or x is False:
            continue
        if k == "prises":
            c += ["--prise"] + [f"{n}={kk}" for n, kk in x.items()]
        elif x is True:
            c += ["--" + k]
        else:
            c += ["--" + k, str(x)]
    return c


def _sous_processus(cmd, sortie=None):
    """Lance cmd, recopie sa sortie ligne a ligne ; rend (code, texte, resultat JSON de la derniere ligne RESULTAT)."""
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1", HF_HUB_OFFLINE="1")
    p = subprocess.Popen(cmd, cwd=str(S.VOICEFORGE), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env,
                         text=True, encoding="utf-8", errors="replace", creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    lignes, res = [], None
    for ligne in p.stdout:
        lignes.append(ligne)
        if ligne.startswith("RESULTAT "):
            try:
                res = json.loads(ligne[9:])
            except ValueError:
                pass
            continue
        (sortie or sys.stdout).write(ligne); (sortie or sys.stdout).flush()
    return p.wait(), "".join(lignes), res


# ---------------------------------------------------------------- une etape
def executer(etape, vid, travail=None, essai=False, options=None):
    if etape not in REGISTRE:
        raise ErreurRecette(f"etape inconnue : {etape} (connues : {', '.join(REGISTRE)})")
    v = Voix(vid, travail).exiger()
    plan, fait, faire = REGISTRE[etape]
    type_ = S.TYPE_ETAPE[etape]
    if essai:
        p = plan(v)
        return dict(etape=etape, voix=vid, essai=True, type=type_, deja_faite=bool(fait(v)), pret=not p.get("manque"), plan=p,
                    interprete=str(python_pour(type_)), interprete_present=python_pour(type_).exists(),
                    commande=" ".join(commande(etape, vid, travail, options)))
    if etape in ECRIT_AU_CATALOGUE:
        v.proteger(etape)
    if not (options or {}):  # un choix manuel n'a pas besoin des entrees de l'analyse
        p = plan(v)
        if p.get("manque") and not p.get("sautee"):
            raise ErreurRecette(f"{etape} : " + " ; ".join(p["manque"][:3]) + (" ..." if len(p["manque"]) > 3 else ""))
    if not capable(type_):
        py = python_pour(type_)
        if not py.exists():
            raise ErreurRecette(f"interprete {type_} absent : {py}")
        code, texte, res = _sous_processus(commande(etape, vid, v.racine_travail, options))
        if code == 2 and res and res.get("erreur"):
            raise ErreurRecette(res["erreur"])
        if code != 0:
            raise ErreurEtape(etape, code, texte)
        return res
    t = time.time()
    if type_ == "gpu":
        with reserve("gpu", "voiceforge/recipe/"+etape):
            r = faire(v, **(options or {}))
    else:
        r = faire(v, **(options or {}))
    return dict(etape=etape, voix=vid, secondes=round(time.time() - t, 1), resultat=r)


class ErreurEtape(Exception):
    def __init__(self, etape, code, texte):
        self.etape, self.code, self.texte = etape, code, texte
        self.oom = code == 3 or any(m in texte.lower() for m in OOM)
        derniere = [l for l in texte.strip().splitlines() if l.strip()][-1:] or [""]
        super().__init__(f"{etape} a echoue (code {code}{', memoire video pleine' if self.oom else ''}) : {derniere[0][:300]}")


# ---------------------------------------------------------------- toute la voix
def nouvelle_voix(vid, travail=None, essai=False, jusqua=None, essais_oom=S.ESSAIS_OOM, attente_oom=S.ATTENTE_OOM_S):
    """Enchaine toutes les etapes de la voix, chacune dans un processus neuf (memoire video rendue entre deux etapes).
    Saute ce qui est deja fait et a jour ; reessaie une etape qui manque de memoire video ; s'arrete a la premiere vraie erreur."""
    v = Voix(vid, travail).exiger()
    v.proteger("toute la recette")
    rapport = []
    for e, type_, nom in S.ETAPES:
        if fait_ou_saute(v, e):
            rapport.append(dict(etape=e, statut="deja faite")); print(f"[{vid}] {nom} : deja faite", flush=True)
        elif essai:
            r = executer(e, vid, travail, essai=True)
            rapport.append(dict(etape=e, statut="a faire", pret=r["pret"], manque=r["plan"].get("manque", [])))
            print(f"[{vid}] {nom} : a faire{'' if r['pret'] else ' (attend : ' + '; '.join(r['plan']['manque'][:2]) + ')'}", flush=True)
        else:
            for n in range(1, essais_oom + 1):
                print(f"[{vid}] {nom} : lancee (essai {n})", flush=True)
                code, texte, res = _sous_processus(commande(e, vid, v.racine_travail))
                if code == 0:
                    rapport.append(dict(etape=e, statut="faite", essais=n, resultat=(res or {}).get("resultat"))); break
                err = ErreurEtape(e, code, texte)
                if not err.oom or n == essais_oom:
                    rapport.append(dict(etape=e, statut="echec", erreur=str(err)))
                    print(f"[{vid}] {nom} : ECHEC", flush=True)
                    return dict(voix=vid, fini=False, etapes=rapport, erreur=str(err))
                print(f"[{vid}] {nom} : memoire video pleine, nouvel essai dans {attente_oom} s", flush=True)
                time.sleep(attente_oom)
        if jusqua and e == jusqua:
            break
    f = v.fiche() or {}
    return dict(voix=vid, fini=not essai and fait_ou_saute(v, "fiche"), etat=f.get("etat"), etapes=rapport, catalogue=str(v.catalogue))


def fait_ou_saute(v, e):
    p = REGISTRE[e][0]
    try:
        return bool(REGISTRE[e][1](v)) or bool(p(v).get("sautee"))
    except Exception:  # noqa: BLE001
        return False
