# -*- coding: utf-8 -*-
"""comparer : la voix contre tout Catalog/Characters/Voices/Base (Resemblyzer, maitre contre maitre et graine contre graine).
Au-dessus du seuil du standard (0,75), la paire est signalee : deux voix trop proches pour deux personnages du meme jeu."""
import time

from . import standard as S
from .voix import ErreurRecette, ecrire_json


def plan_comparer(v):
    ent = [dict(chemin=str(v.maitre()), existe=v.maitre().exists())]
    autres = [d.name for d in sorted(S.modeles().iterdir()) if d.is_dir() and d.name.startswith("VM-") and d.name != v.id] if S.modeles().exists() else []
    return dict(entrees=ent, sorties=[dict(chemin=str(v.dossier / "comparer.json"), existe=(v.dossier / "comparer.json").exists())],
                manque=[] if ent[0]["existe"] else [f"maitre absent : {ent[0]['chemin']}"], contre=autres)


def comparer(v):
    p = plan_comparer(v)
    if p["manque"]:
        raise ErreurRecette(" ; ".join(p["manque"]))
    from . import mesure as M
    em = M.Empreintes(v.racine_travail)
    e_m = em.de(v.maitre())
    g = v.catalogue / "recette" / "graine.wav"
    e_g = em.de(g) if g.exists() else None
    maitres, graines = {}, {}
    for a in p["contre"]:
        d = S.modeles() / a
        fm, fg = d / "reference" / f"{a}__reference.wav", d / "recette" / "graine.wav"
        if fm.exists():
            maitres[a] = M.cos(e_m, em.de(fm))
        if fg.exists() and e_g is not None:
            graines[a] = M.cos(e_g, em.de(fg))
    em.garder()
    proche = max(maitres, key=maitres.get) if maitres else None
    trop = sorted([a for a, x in maitres.items() if x > S.SEUIL_SIMILARITE], key=lambda a: -maitres[a])
    out = dict(voix=v.id, outil=S.OUTIL_SIMILARITE, seuil=S.SEUIL_SIMILARITE, maitres=maitres, graines=graines, plus_proche=proche,
               similarite_plus_proche=maitres.get(proche), trop_proches=trop, date=time.strftime("%Y-%m-%d %H:%M:%S"))
    ecrire_json(v.dossier / "comparer.json", out)
    v.noter("comparer", plus_proche=proche, trop_proches=trop)
    return out
