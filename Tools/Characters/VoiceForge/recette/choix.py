# -*- coding: utf-8 -*-
"""Les choix de la recette, faits automatiquement avec les regles du standard (avant : a la main sur le box) :
choisir_graine, choisir_segments, choisir_invite. Chacun mesure (Resemblyzer, faster-whisper ; CPU), ecrit son analyse et son
choix dans le dossier de travail. L'interface peut remplacer un choix (« choisir une autre graine ») : le choix devient « manuel »
et les etapes qui en dependent sont a refaire.
Les regles pures (regle_graine, regle_segments, regle_invite) ne mesurent rien : elles se testent sur des mesures deja faites."""
import time
from pathlib import Path

from . import standard as S
from .voix import ErreurRecette, ecrire_json, lire_json


# =============================================================== regles pures
def regle_graine(candidates, plage_f0, age):
    """candidates : [{seed, wer, duree_s, silence_interne_max_s, syll_s, f0, crete_vraie_dbtp, sim_max}] -> (seed, candidates annotees).
    Valide si toutes les regles passent ; parmi les valides, la plus basse similarite maximale avec le catalogue.
    Si aucune n'est valide : celle qui rate le moins de regles, puis la plus basse similarite (signale)."""
    R = S.TRI_GRAINE
    dmin = R["debit_min_70_ans"] if age >= 70 else R["debit"][0]
    for c in candidates:
        r = []
        if c.get("wer") is None or c["wer"] > R["wer_max"]: r.append(f"erreur de mots {c.get('wer')} > {R['wer_max']}")
        if not (R["duree_s"][0] <= c["duree_s"] <= R["duree_s"][1]): r.append(f"duree {c['duree_s']} s hors {R['duree_s'][0]}-{R['duree_s'][1]} s")
        if c["silence_interne_max_s"] >= R["silence_interne_max_s"]: r.append(f"silence interne {c['silence_interne_max_s']} s")
        if not (dmin <= c["syll_s"] <= R["debit"][1]): r.append(f"debit {c['syll_s']} syll/s hors {dmin}-{R['debit'][1]}")
        if plage_f0 and (c.get("f0") is None or not (plage_f0[0] <= c["f0"] <= plage_f0[1])): r.append(f"hauteur {c.get('f0')} Hz hors {plage_f0[0]}-{plage_f0[1]} Hz")
        if c.get("crete_vraie_dbtp") is not None and c["crete_vraie_dbtp"] > R["crete_vraie_max_dbtp"]: r.append(f"crete vraie {c['crete_vraie_dbtp']} dBTP > {R['crete_vraie_max_dbtp']}")
        c["rejets"] = r
    simk = lambda c: c["sim_max"] if c.get("sim_max") is not None else 0.0  # noqa: E731
    ok = [c for c in candidates if not c["rejets"]]
    g = min(ok, key=simk) if ok else min(candidates, key=lambda c: (len(c["rejets"]), simk(c)))
    for c in candidates:
        c["retenue"] = c is g
    return g["seed"], candidates, bool(ok)


def regle_segments(prises):
    """prises : [{n, k, wer, silence_interne_max_s, syll_s, sim_graine, asr?}] -> ({"1": k, ...}, mediane, prises annotees).
    Rejet si erreur de mots > meilleure du paragraphe, silence interne > 1,0 s, debit a plus de 20 % de la mediane de la voix ;
    puis la plus proche de la graine. Aucune restante : la meilleure erreur de mots, puis la plus proche."""
    import statistics
    med = float(statistics.median([p["syll_s"] for p in prises]))
    choix = {}
    for n in sorted({p["n"] for p in prises}):
        ps = [p for p in prises if p["n"] == n]; best = min(p["wer"] for p in ps)
        for p in ps:
            r = []
            if p["wer"] > best: r.append(f"erreur de mots {p['wer']} > meilleure {best} (ASR : {p.get('asr', '')!r})")
            if p["silence_interne_max_s"] > S.TRI_SEGMENTS["silence_interne_max_s"]: r.append(f"silence interne {p['silence_interne_max_s']} s")
            if abs(p["syll_s"] - med) / med > S.TRI_SEGMENTS["ecart_debit_max"]: r.append(f"debit {p['syll_s']} syll/s, mediane {round(med, 2)}")
            p["rejets"] = r
            p.pop("retenue", None)
        ok = [p for p in ps if not p["rejets"]] or sorted(ps, key=lambda p: (p["wer"], -p["sim_graine"]))[:1]
        g = max(ok, key=lambda p: p["sim_graine"]); g["retenue"] = True
        choix[str(n)] = g["k"]
    return choix, round(med, 2), prises


def regle_invite(resume):
    """resume : [{seg, wer_moy, sim_graine_moy}] -> le segment a la plus faible erreur de mots moyenne, puis la plus forte similarite."""
    return sorted(resume, key=lambda r: (r["wer_moy"], -r["sim_graine_moy"]))[0]["seg"]


# =============================================================== aides de mesure
def _graine_emb(v):
    from . import mesure as M
    y = M.load16(v.graine_catalogue()); return y, M.emb(y)


def _autres_du_catalogue(v):
    """Maitres et graines des autres voix du catalogue (comparaison des graines candidates)."""
    out = []
    if not S.modeles().exists():
        return out
    for d in sorted(S.modeles().iterdir()):
        if not d.is_dir() or d.name == v.id or not d.name.startswith("VM-"):
            continue
        for f in (d / "reference" / f"{d.name}__reference.wav", d / "recette" / "graine.wav"):
            if f.exists():
                out.append((d.name, "maitre" if f.name.endswith("__reference.wav") else "graine", f))
    return out


def _choix_manuel(v, nom, valeur, **extra):
    ecrire_json(v.dossier / nom, dict(choix=valeur, par="manuel", date=time.strftime("%Y-%m-%d %H:%M:%S"), **extra))


# =============================================================== etapes
def plan_choisir_graine(v):
    if not v.nouvelle:
        return dict(sautee=f"remake de {v.source} : graine reprise", entrees=[], sorties=[], manque=[])
    ent = [dict(chemin=str(v.candidate(s)), existe=v.candidate(s).exists()) for s in v.candidats()]
    return dict(entrees=ent, sorties=[dict(chemin=str(v.dossier / f), existe=(v.dossier / f).exists()) for f in ("analyse-graines.json", "choix-graine.json")],
                manque=[f"graine candidate absente : {e['chemin']}" for e in ent if not e["existe"]], plage_f0=v.plage_f0())


def fait_choisir_graine(v):
    return (not v.nouvelle) or (v.dossier / "choix-graine.json").exists() or (v.d or {}).get("seed") is not None


def choisir_graine(v, seed=None):
    """Mesure les graines candidates (erreur de mots, duree, debit, hauteur, silences, crete, similarite avec le catalogue)
    et choisit ; seed=N : choix manuel d'une autre candidate (l'interface)."""
    p = plan_choisir_graine(v)
    if p.get("sautee"):
        return dict(sautee=p["sautee"])
    if seed is not None:
        seed = int(seed)
        if seed not in v.candidats() or not v.candidate(seed).exists():
            raise ErreurRecette(f"{v.id} : la seed {seed} n'est pas une graine candidate faite ({v.candidats()})")
        _choix_manuel(v, "choix-graine.json", seed, seed=seed)
        v.noter("choisir_graine", seed=seed, par="manuel")
        return dict(seed=seed, par="manuel")
    if p["manque"]:
        raise ErreurRecette(" ; ".join(p["manque"]))
    from . import audio as A
    from . import mesure as M
    em = M.Empreintes(v.racine_travail)
    autres = [(i, t, em.de(f)) for i, t, f in _autres_du_catalogue(v)]
    cands = []
    for s in v.candidats():
        f = v.candidate(s); y = M.load16(f); h = M.transcrire(y); e = M.emb(y)
        sims = {f"{i}:{t}": M.cos(e, x) for i, t, x in autres}
        cands.append(dict(seed=s, duree_s=round(len(y) / 16000, 2), wer=M.wer(S.TEXTE_GRAINE, h), asr=h, f0=M.f0(y),
                          syll_s=round(S.SYLLABES_GRAINE / (len(y) / 16000), 2), silence_interne_max_s=M.trous(y),
                          plancher_bruit_db=M.plancher(y), **A.r128(f), sim_catalogue=sims, sim_max=max(sims.values()) if sims else None))
    em.garder()
    seed, cands, valide = regle_graine(cands, v.plage_f0(), v.age)
    regle = ("valide si erreur de mots <= 0,03, 11 a 16 s, aucun silence interne >= 1 s, debit 3,3 a 4,35 syll/s (3,1 a 70 ans et plus), "
             f"hauteur dans {v.plage_f0()} Hz, crete vraie <= -1,5 dBTP ; parmi les valides, la plus basse similarite maximale "
             "(Resemblyzer) avec les maitres et graines du catalogue. Choix a la mesure, sans ecoute.")
    ecrire_json(v.dossier / "analyse-graines.json", dict(description=v.d.get("description"), plage_f0=v.plage_f0(), candidates=cands))
    ecrire_json(v.dossier / "choix-graine.json", dict(choix=seed, seed=seed, par="auto", toutes_regles=valide, regle=regle, date=time.strftime("%Y-%m-%d %H:%M:%S")))
    v.noter("choisir_graine", seed=seed, par="auto", toutes_regles=valide)
    return dict(seed=seed, par="auto", toutes_regles=valide, candidates=[{k: c[k] for k in ("seed", "wer", "f0", "syll_s", "sim_max", "rejets")} for c in cands])


def plan_choisir_segments(v):
    ent = [dict(chemin=str(v.segment(n, k)), existe=v.segment(n, k).exists()) for n in range(1, 7) for k in range(1, S.PRISES_PAR_PARAGRAPHE + 1)]
    ent.insert(0, dict(chemin=str(v.graine_catalogue()), existe=v.graine_catalogue().exists()))
    return dict(entrees=ent, sorties=[dict(chemin=str(v.dossier / f), existe=(v.dossier / f).exists()) for f in ("analyse-segments.json", "choix-segments.json")],
                manque=[f"absent : {e['chemin']}" for e in ent if not e["existe"]])


def fait_choisir_segments(v):
    a = lire_json(v.dossier / "analyse-segments.json")
    return v.choix_segments() is not None and a is not None and (a.get("seed") is None or v.seed() is None or int(a["seed"]) == v.seed())


def plus_recent(a, *amont):
    """a existe et n'est pas plus vieux que ce dont il depend (les fichiers amont absents ne comptent pas)."""
    a = Path(a)
    if not a.exists():
        return False
    t = a.stat().st_mtime
    return all(t + 1 >= Path(b).stat().st_mtime for b in amont if b and Path(b).exists())


def _choix_garde(v, nom, auto, garder, amont):
    """Un choix manuel (ou de l'ancien box) deja la est garde, sauf demande contraire (--auto) ou s'il est plus vieux que ce qu'il
    choisit (prises refaites) : l'analyse est quand meme ecrite."""
    avant = v._choix(nom)
    propre = v.dossier / nom
    perime = propre.exists() and not plus_recent(propre, amont)
    if garder and not perime and avant is not None and (not isinstance(avant, dict) or avant.get("par") != "auto"):
        return (avant.get("choix") if isinstance(avant, dict) and "choix" in avant else avant), True
    return auto, False


def _ecrire_choix(v, nom, o):
    """N'ecrit le choix que s'il change (sinon les etapes suivantes se croiraient perimees)."""
    avant = lire_json(v.dossier / nom)
    if avant and avant.get("choix") == o["choix"] and avant.get("par") == o["par"] and avant.get("auto") == o.get("auto"):
        return
    ecrire_json(v.dossier / nom, o)


def choisir_segments(v, prises=None, garder=True):
    """Note les 4 prises de chaque paragraphe et choisit (regle_segments) ; prises={"3": 2} : choix manuel de paragraphes."""
    if prises:
        c = v.choix_segments()
        if c is None:
            choisir_segments(v)
            c = v.choix_segments()
        for n, k in prises.items():
            n, k = str(int(n)), int(k)
            if n not in c or not (1 <= k <= S.PRISES_PAR_PARAGRAPHE) or not v.segment(int(n), k).exists():
                raise ErreurRecette(f"{v.id} : prise {n}={k} impossible")
            c[n] = k
        _choix_manuel(v, "choix-segments.json", c)
        v.noter("choisir_segments", choix=c, par="manuel")
        return dict(choix=c, par="manuel")
    p = plan_choisir_segments(v)
    if p["manque"]:
        raise ErreurRecette(" ; ".join(p["manque"][:3]) + (" ..." if len(p["manque"]) > 3 else ""))
    from . import audio as A
    from . import mesure as M
    gy, ge = _graine_emb(v); out = []
    for n, texte in enumerate(S.ANNEXE_A, start=1):
        for k in range(1, S.PRISES_PAR_PARAGRAPHE + 1):
            f = v.segment(n, k); y = M.load16(f); hyp = M.transcrire(y)
            out.append(dict(n=n, k=k, duree_s=round(len(y) / 16000, 2), sim_graine=M.cos(M.emb(y), ge), f0=M.f0(y),
                            wer=M.wer(texte, hyp), asr=hyp, silence_interne_max_s=M.trous(y), **A.r128(f),
                            syll_s=round(S.SYLLABES_ANNEXE_A[n - 1] / (len(y) / 16000), 2)))
    auto, med, out = regle_segments(out)
    choix, garde = _choix_garde(v, "choix-segments.json", auto, garder, v.dossier / "segments" / "info.json")
    choix = {str(k): int(x) for k, x in choix.items()}
    for p_ in out:
        p_["choisie"] = choix.get(str(p_["n"])) == p_["k"]
    ecrire_json(v.dossier / "analyse-segments.json", dict(seed=v.seed(), graine_f0=M.f0(gy), debit_median_syll_s=med, prises=out, choix_auto=auto))
    par = "garde" if garde else "auto"
    _ecrire_choix(v, "choix-segments.json", dict(choix=choix, par=par, auto=auto, date=time.strftime("%Y-%m-%d %H:%M:%S")))
    v.noter("choisir_segments", choix=choix, auto=auto, par=par)
    return dict(choix=choix, auto=auto, par=par, debit_median_syll_s=med)


def plan_choisir_invite(v):
    ent = [dict(chemin=str(v.maitre()), existe=v.maitre().exists()), dict(chemin=str(v.dossier / "maitre.json"), existe=(v.dossier / "maitre.json").exists())]
    ent += [dict(chemin=str(v.sonde(n, j, k)), existe=v.sonde(n, j, k).exists())
            for n in range(1, S.SEGMENTS_MAITRE + 1) for j in range(1, len(S.SONDES) + 1) for k in range(1, S.PRISES_PAR_SONDE + 1)]
    return dict(entrees=ent, sorties=[dict(chemin=str(v.dossier / f), existe=(v.dossier / f).exists()) for f in ("analyse-sondage.json", "choix-invite.json")],
                manque=[f"absent : {e['chemin']}" for e in ent if not e["existe"]])


def fait_choisir_invite(v):
    a = lire_json(v.dossier / "analyse-sondage.json")
    m = lire_json(v.dossier / "maitre.json") or {}
    return v.choix_invite() is not None and a is not None and (a.get("maitre_gain_db") is None or a["maitre_gain_db"] == m.get("gain_db"))


def choisir_invite(v, segment=None, garder=True):
    """Mesure le maitre et les sondes, choisit l'invite (regle_invite) ; segment=n : choix manuel."""
    if segment is not None:
        segment = int(segment)
        if not (1 <= segment <= S.SEGMENTS_MAITRE) or not v.invite(segment).exists():
            raise ErreurRecette(f"{v.id} : segment {segment} impossible comme invite")
        _choix_manuel(v, "choix-invite.json", segment)
        v.noter("choisir_invite", segment=segment, par="manuel")
        return dict(segment=segment, par="manuel")
    p = plan_choisir_invite(v)
    if p["manque"]:
        raise ErreurRecette(" ; ".join(p["manque"][:3]) + (" ..." if len(p["manque"]) > 3 else ""))
    import numpy as np
    from . import audio as A
    from . import mesure as M
    gy, ge = _graine_emb(v)
    ref = v.maitre(); y = M.load16(ref); E = M.emb(y)
    win = M.fenetres(y); hyp = M.transcrire(y); info = lire_json(v.dossier / "maitre.json")
    segs = info["segments"]; textes = [x["texte"] for x in segs]
    syl = [S.SYLLABES_GRAINE] + S.SYLLABES_ANNEXE_A
    parole = sum(x["fin_s"] - x["debut_s"] for x in segs)
    win_b = M.fenetres(y, int(segs[1]["debut_s"] * 16000))  # partie lue par Base (apres la graine)
    m = dict(duree_s=round(len(y) / 16000, 2), **A.r128(ref), sim_maitre_graine=M.cos(E, ge),
             fenetres_10s_sim_graine=[M.cos(M.emb(w), ge) for w in win], fenetres_10s_f0=[M.f0(w) for w in win],
             fenetres_10s_base_sim_graine=[M.cos(M.emb(w), ge) for w in win_b],
             wer=M.wer(" ".join(textes), hyp), asr=hyp, plancher_bruit_db=M.plancher(y), syllabes=sum(syl),
             debit_syll_s_avec_pauses=round(sum(syl) / (len(y) / 16000 - S.SILENCE_DEBUT_S - S.SILENCE_FIN_S), 2),
             debit_syll_s_parole=round(sum(syl) / parole, 2),
             debit_syll_s_par_segment=[round(syl[i] / (x["fin_s"] - x["debut_s"]), 2) for i, x in enumerate(segs)],
             sonie_par_segment_lufs=[A.r128_segment(ref, x["debut_s"], x["fin_s"]) for x in segs])
    sondes = []
    for n in range(1, len(segs) + 1):
        for j, q in enumerate(S.SONDES, start=1):
            for k in range(1, S.PRISES_PAR_SONDE + 1):
                z = M.load16(v.sonde(n, j, k)); h = M.transcrire(z)
                sondes.append(dict(seg=n, q=j, k=k, sim_graine=M.cos(M.emb(z), ge), sim_maitre=M.cos(M.emb(z), E), wer=M.wer(q, h), asr=h,
                                   duree_s=round(len(z) / 16000, 2), syll_s=round(S.SYLLABES_SONDES[j - 1] / (len(z) / 16000), 2)))
    resume = []
    for n in range(1, len(segs) + 1):
        s = [x for x in sondes if x["seg"] == n]
        resume.append(dict(seg=n, wer_moy=round(float(np.mean([x["wer"] for x in s])), 3), echecs=sum(x["wer"] > 0 for x in s),
                           sim_graine_moy=round(float(np.mean([x["sim_graine"] for x in s])), 3), sim_graine_min=min(x["sim_graine"] for x in s),
                           duree_invite_s=round(S.SILENCE_DEBUT_S + segs[n - 1]["fin_s"] - segs[n - 1]["debut_s"] + S.SILENCE_FIN_S, 2)))
    auto = regle_invite(resume)
    n, garde = _choix_garde(v, "choix-invite.json", auto, garder, v.dossier / "maitre.json")
    n, par = int(n), ("garde" if garde else "auto")
    ecrire_json(v.dossier / "analyse-sondage.json", dict(maitre=m, sondage=resume, sondes=sondes, retenu=n, retenu_auto=auto, maitre_gain_db=info.get("gain_db")))
    _ecrire_choix(v, "choix-invite.json", dict(choix=n, par=par, auto=auto, date=time.strftime("%Y-%m-%d %H:%M:%S")))
    v.noter("choisir_invite", segment=n, auto=auto, par=par)
    return dict(segment=n, auto=auto, par=par, maitre=dict(duree_s=m["duree_s"], lufs=m["lufs"], crete_vraie_dbtp=m["crete_vraie_dbtp"], wer=m["wer"]))
