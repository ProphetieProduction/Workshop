# -*- coding: utf-8 -*-
"""Les etapes GPU de la recette (Qwen3-TTS, .venv Qwen) : graines, segments, maitre, test_capacite.
Deplacees de Tools/Integrations/Qwen3-TTS/voix_modeles_v02.py, une voix a la fois ; memes graines (seeds), memes reglages, meme audio."""
import hashlib
import shutil
import time

from . import standard as S
from .voix import ErreurRecette, ecrire_json, lire_json


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def _gen(base, texte, invite, s):
    from . import audio as A
    A.seed_all(s)
    w, sr = base.generate_voice_clone(text=texte, language=S.LANGUE_MODELE, voice_clone_prompt=invite, **S.GEN)
    assert sr == S.SR
    return A.trim(w[0], sr)


def textes_maitre():
    """Texte de chaque segment du maitre : 1 = graine, 2-7 = annexe A."""
    return [S.TEXTE_GRAINE] + list(S.ANNEXE_A)


def long30(n_invite):
    """Ligne 11 longue (~30 s) : deux paragraphes consecutifs de l'annexe A, autres que celui de l'invite."""
    para = n_invite - 1  # segment n du maitre = paragraphe n-1 de l'annexe A (segment 1 = graine)
    a, b = next(p for p in S.PAIRES_11LONG if para not in p)
    return [a, b], S.ANNEXE_A[a - 1] + " " + S.ANNEXE_A[b - 1]


# =============================================================== plans (pour --essai et l'interface : rien n'est charge)
def _f(p):
    return dict(chemin=str(p), existe=p.exists())


def plan_graines(v):
    if not v.nouvelle:
        return dict(sautee=f"remake de {v.source} : sa graine est reprise, pas de VoiceDesign", entrees=[], sorties=[], manque=[])
    cands = v.candidats()
    manque = [] if cands else ["aucune seed candidate dans la definition"]
    if not (v.d or {}).get("description"):
        manque.append("description physique absente")
    if not S.POIDS_VOICEDESIGN.exists():
        manque.append(f"poids VoiceDesign absents ({S.POIDS_VOICEDESIGN})")
    return dict(entrees=[_f(S.POIDS_VOICEDESIGN)], sorties=[_f(v.candidate(s)) for s in cands], manque=manque,
                prompt=(v.d or {}).get("description", "") + S.NEUTRE, texte=S.TEXTE_GRAINE)


def plan_segments(v):
    manque, s = [], v.seed()
    if s is None:
        manque.append("aucune graine choisie (etape choisir_graine)")
    src = v.graine_catalogue() if v.source else (v.candidate(s) if s is not None else None)
    if src is not None and not src.exists() and not v.graine_catalogue().exists():
        manque.append(f"graine absente : {src}")
    if not S.POIDS_BASE.exists():
        manque.append(f"poids Base absents ({S.POIDS_BASE})")
    sorties = [_f(v.segment(n, k)) for n in range(1, len(S.ANNEXE_A) + 1) for k in range(1, S.PRISES_PAR_PARAGRAPHE + 1)]
    return dict(entrees=[_f(p) for p in [src, S.POIDS_BASE] if p is not None], sorties=[_f(v.graine_catalogue())] + sorties, manque=manque, seed=s)


def plan_maitre(v):
    manque, c = [], v.choix_segments()
    if not c:
        manque.append("prises non choisies (etape choisir_segments)")
    if not v.graine_catalogue().exists():
        manque.append(f"graine absente au catalogue : {v.graine_catalogue()}")
    entrees = [_f(v.graine_catalogue())] + ([_f(v.segment(n, c[str(n)])) for n in range(1, 7)] if c else [])
    manque += [f"prise absente : {e['chemin']}" for e in entrees[1:] if not e["existe"]]
    sondes = [_f(v.sonde(n, j, k)) for n in range(1, S.SEGMENTS_MAITRE + 1) for j in range(1, len(S.SONDES) + 1) for k in range(1, S.PRISES_PAR_SONDE + 1)]
    return dict(entrees=entrees, sorties=[_f(v.maitre()), _f(v.dossier / "maitre.json")] + [_f(v.invite(n)) for n in range(1, S.SEGMENTS_MAITRE + 1)] + sondes,
                manque=manque, choix=c)


def plan_test(v):
    manque, n = [], v.choix_invite()
    if not n:
        manque.append("invite non choisie (etape choisir_invite)")
    inv = v.invite(n) if n else None
    if inv is not None and not inv.exists():
        manque.append(f"invite absente : {inv}")
    return dict(entrees=[_f(inv)] if inv else [], sorties=[_f(v.prompt_retenu()), _f(v.dossier / "tests.json")] + [_f(v.test(t[0])) for t in S.TESTS],
                manque=manque, invite=n)


# =============================================================== fait ? (saute ce qui existe deja)
def fait_graines(v):
    return (not v.nouvelle) or (bool(v.candidats()) and all(v.candidate(s).exists() for s in v.candidats()))


def fait_segments(v):
    info = lire_json(v.dossier / "segments" / "info.json")
    s = v.seed()
    ok = all(v.segment(n, k).exists() for n in range(1, 7) for k in range(1, S.PRISES_PAR_PARAGRAPHE + 1)) and v.graine_catalogue().exists()
    # Faites avec une autre graine (l'interface a choisi une autre candidate) : a refaire.
    return ok and (info is None or s is None or int(info.get("seed", s)) == s)


def fait_maitre(v):
    """Fait et a jour : memes prises choisies et meme graine que celles enregistrees dans maitre.json (contenu, pas les dates :
    un fichier de choix reecrit a l'identique ne relance pas le GPU)."""
    m = lire_json(v.dossier / "maitre.json")
    if not m or not v.maitre().exists():
        return False
    c = v.choix_segments()
    if c and m.get("choix_segments") and {str(k): int(x) for k, x in m["choix_segments"].items()} != c:
        return False
    if m.get("seed") is not None and v.seed() is not None and int(m["seed"]) != v.seed():
        return False
    return all(v.sonde(n, j, k).exists() for n in range(1, S.SEGMENTS_MAITRE + 1) for j in range(1, len(S.SONDES) + 1) for k in range(1, S.PRISES_PAR_SONDE + 1))


def fait_test(v):
    t = lire_json(v.dossier / "tests.json")
    if not t or not v.prompt_retenu().exists() or not all(v.test(x[0]).exists() for x in S.TESTS):
        return False
    m = lire_json(v.dossier / "maitre.json") or {}
    if t.get("maitre_gain_db") is not None and m.get("gain_db") is not None and t["maitre_gain_db"] != m["gain_db"]:
        return False
    if t.get("seed") is not None and v.seed() is not None and int(t["seed"]) != v.seed():
        return False
    n = v.choix_invite()
    return n is None or int(t.get("invite", n)) == n


# =============================================================== etapes
def graines(v, modele=None):
    """VoiceDesign : une graine candidate par seed de la definition (texte de la graine, lecture neutre)."""
    from . import audio as A
    p = plan_graines(v)
    if p.get("sautee"):
        return dict(sautee=p["sautee"])
    if p["manque"]:
        raise ErreurRecette(" ; ".join(p["manque"]))
    vd = modele or A.charger(S.POIDS_VOICEDESIGN)
    t = time.time(); faites = []
    for s in v.candidats():
        if v.candidate(s).exists():
            continue
        A.seed_all(s)
        w, sr = vd.generate_voice_design(text=S.TEXTE_GRAINE, language=S.LANGUE_MODELE, instruct=v.d["description"] + S.NEUTRE, **S.GEN)
        assert sr == S.SR
        A.ecrire(v.candidate(s), A.trim(w[0], sr), S.SR)
        faites.append(s)
    v.noter("graines", seeds=v.candidats(), faites=faites, secondes=round(time.time() - t, 1), machine=A.machine())
    return dict(graines=[str(v.candidate(s)) for s in v.candidats()], faites=faites)


def adopter_graine(v):
    """Voix nouvelle : la candidate choisie devient recette/graine.wav au catalogue, octet pour octet.
    Si une autre graine y est deja : remplacee seulement si la voix n'est pas encore approuvee (sinon refus)."""
    if v.source:
        return
    dest, src = v.graine_catalogue(), v.candidate(v.seed())
    if dest.exists():
        if dest.read_bytes() == src.read_bytes():
            return
        v.proteger("recette/graine.wav")
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dest)


def segments(v, modele=None):
    """Base lit les 6 paragraphes de l'annexe A, 4 prises par paragraphe, invite = la graine."""
    from . import audio as A
    p = plan_segments(v)
    if p["manque"]:
        raise ErreurRecette(" ; ".join(p["manque"]))
    seed = v.seed()
    adopter_graine(v)
    info = lire_json(v.dossier / "segments" / "info.json")
    refaire = info is not None and int(info.get("seed", seed)) != seed
    base = modele or A.charger(S.POIDS_BASE)
    g, sr = A.lire(v.graine_catalogue())
    assert sr == S.SR
    t = time.time()
    invite = base.create_voice_clone_prompt(ref_audio=(g, S.SR), ref_text=S.TEXTE_GRAINE, x_vector_only_mode=False)
    for n, texte in enumerate(S.ANNEXE_A, start=1):
        for k in range(1, S.PRISES_PAR_PARAGRAPHE + 1):
            if v.segment(n, k).exists() and not refaire:
                continue
            x = _gen(base, texte, invite, S.seed_segment(seed, n, k))
            A.ecrire(v.segment(n, k), x, S.SR, "FLOAT")
    ecrire_json(v.dossier / "segments" / "info.json", dict(seed=seed, graine_sha256=sha(v.graine_catalogue())))
    v.noter("segments", seed=seed, secondes=round(time.time() - t, 1), machine=A.machine())
    return dict(segments=len(S.ANNEXE_A) * S.PRISES_PAR_PARAGRAPHE)


def _gain_maitre(x, tmp):
    from . import audio as A
    A.ecrire(tmp, x, S.SR, "FLOAT"); m = A.r128(tmp); tmp.unlink()
    g = S.CIBLE_LUFS - m["lufs"]
    tp_max = S.CRETE_VRAIE_MAX_DBTP - S.MARGE_CRETE_DB
    limite = m["crete_vraie_dbtp"] + g > tp_max
    if limite:
        g = tp_max - m["crete_vraie_dbtp"]
    return g, limite, m


def maitre(v, modele=None):
    """Assemble le maitre (0,3 s + graine + 6 segments separes de 0,45 s + 1 s), gain seul vers -23 LUFS / <= -3 dBTP,
    puis sonde les 7 segments comme invites (3 phrases x 2 prises chacun)."""
    import numpy as np
    from . import audio as A
    p = plan_maitre(v)
    if p["manque"]:
        raise ErreurRecette(" ; ".join(p["manque"]))
    v.proteger("reference/")
    choix, textes, seed = p["choix"], textes_maitre(), v.seed()
    segs = [A.lire(v.graine_catalogue())[0]] + [A.lire(v.segment(n, choix[str(n)]))[0] for n in range(1, 7)]
    roles = ["graine_voicedesign"] + ["clone_base"] * 6
    prises = [None] + [choix[str(n)] for n in range(1, 7)]
    morceaux, bornes, pos = [A.zeros(S.SILENCE_DEBUT_S)], [], S.SILENCE_DEBUT_S
    for i, s in enumerate(segs):
        bornes.append((round(pos, 3), round(pos + len(s) / S.SR, 3))); pos += len(s) / S.SR
        morceaux.append(s)
        if i < len(segs) - 1:
            morceaux.append(A.zeros(S.PAUSE_S)); pos += S.PAUSE_S
    morceaux.append(A.zeros(S.SILENCE_FIN_S))
    brut = np.concatenate(morceaux)
    g, limite, avant = _gain_maitre(brut, v.dossier / "_tmp.wav")
    lin = 10 ** (g / 20)
    ref = v.maitre()
    A.ecrire(ref, brut * lin, S.SR)
    apres = A.r128(ref)
    info = dict(gain_db=round(g, 2), crete_a_gagne=limite, avant_gain=avant, apres_gain=apres, choix_segments=choix, seed=seed,
                segments=[dict(n=i + 1, role=roles[i], prise=prises[i], paragraphe_annexe_a=(i if i else None),
                               debut_s=b[0], fin_s=b[1], texte=textes[i]) for i, b in enumerate(bornes)])
    # Remake -02 : copie de la graine source dans sa propre recette, octet pour octet.
    if v.source:
        (v.catalogue / "recette").mkdir(parents=True, exist_ok=True)
        shutil.copyfile(v.graine_catalogue(), v.catalogue / "recette" / "graine.wav")
    base = modele or A.charger(S.POIDS_BASE)
    t = time.time()
    for n, s in enumerate(segs, start=1):
        inv_audio = np.concatenate([A.zeros(S.SILENCE_DEBUT_S), s * lin, A.zeros(S.SILENCE_FIN_S)])
        A.ecrire(v.invite(n), inv_audio, S.SR)
        invite = base.create_voice_clone_prompt(ref_audio=(inv_audio, S.SR), ref_text=textes[n - 1], x_vector_only_mode=False)
        for j, q in enumerate(S.SONDES, start=1):
            for k in range(1, S.PRISES_PAR_SONDE + 1):
                x = _gen(base, q, invite, S.seed_sonde(seed, n, j, k))
                A.ecrire(v.sonde(n, j, k), x, S.SR, "FLOAT")
    info["machine"] = A.machine()
    ecrire_json(v.dossier / "maitre.json", info)
    v.noter("maitre", gain_db=info["gain_db"], crete_a_gagne=limite, secondes_sondage=round(time.time() - t, 1), machine=info["machine"])
    return dict(maitre=str(ref), gain_db=info["gain_db"], crete_a_gagne=limite, apres_gain=apres)


def test_capacite(v, modele=None):
    """prompt_retenu.wav (l'invite choisie) puis la feuille de capacite v2, clonee depuis elle."""
    from . import audio as A
    p = plan_test(v)
    if p["manque"]:
        raise ErreurRecette(" ; ".join(p["manque"]))
    v.proteger("reference/ et test/")
    n, seed, textes_m = p["invite"], v.seed(), textes_maitre()
    dest = v.prompt_retenu()
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(v.invite(n), dest)
    a, _ = A.lire(dest)
    base = modele or A.charger(S.POIDS_BASE)
    invite = base.create_voice_clone_prompt(ref_audio=(a, S.SR), ref_text=textes_m[n - 1], x_vector_only_mode=False)
    t = time.time(); textes = {}
    for i, (code, _l, _nom, texte, _parle, _syl) in enumerate(S.TESTS):
        if code == "11long":
            _, texte = long30(n)
        textes[code] = texte
        x = _gen(base, texte, invite, S.seed_test(seed, i))
        A.ecrire(v.test(code), x, S.SR)
    m = A.machine()
    ecrire_json(v.dossier / "tests.json", dict(invite=n, seed=seed, maitre_gain_db=(lire_json(v.dossier / "maitre.json") or {}).get("gain_db"),
                                               texte_invite=textes_m[n - 1], textes=textes, machine=m))
    v.noter("test_capacite", invite=n, secondes=round(time.time() - t, 1), machine=m)
    return dict(invite=n, lignes=len(S.TESTS))
