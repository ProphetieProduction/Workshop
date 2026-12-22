# -*- coding: utf-8 -*-
"""Test de la recette sans modele ni GPU (lit le vrai Catalogue en lecture seule ; ecrit seulement dans un dossier temporaire) :
    moteur\\.venv-mesure\\Scripts\\python.exe -m recette.test_recette        (depuis Tools/Characters/VoiceForge)
Verifie : le standard ; les regles de choix rejouees sur les mesures deja faites de la serie (fiche.json et recette/selection.json
des 16 voix -01 nouvelles : la graine, les prises et l'invite retenues doivent etre les memes) ; la fusion d'une fiche ;
definir / etat / essai sur une voix d'essai."""
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

ECHECS = []


def ok(c, m):
    print(("ok    " if c else "ECHEC ") + m)
    if not c:
        ECHECS.append(m)


def main():
    tmp = Path(tempfile.mkdtemp(prefix="vf-recette-"))
    os.environ["VOICEFORGE_TRAVAIL"] = str(tmp / "travail")
    from . import standard as S
    from . import choix as C
    from .fiche import fusionner
    # ---------------------------------------------------------------- standard
    ok(len(S.ANNEXE_A) == 6 and sum(len(p.split()) for p in S.ANNEXE_A) == S.ANNEXE_A_MOTS == 207, "annexe A : 6 paragraphes, 207 mots")
    ok(S.MOTEURS_ID == ["qwen3-tts-voicedesign", "qwen3-tts-base"] and S.en_dict()["moteurs"] == S.MOTEURS_ID, "identifiants moteur du panneau (VoiceDesign, Base)")
    ok(S.SEGMENTS_MAITRE == 7, "maitre : graine + 6 segments = 7")
    ok((S.SILENCE_DEBUT_S, S.PAUSE_S, S.SILENCE_FIN_S) == (0.3, 0.45, 1.0), "silences 0,3 / 0,45 / 1 s")
    ok(S.CIBLE_LUFS == -23.0 and S.CRETE_VRAIE_MAX_DBTP == -3.0 and S.PRISES_PAR_PARAGRAPHE == 4, "-23 LUFS, -3 dBTP, 4 prises")
    ok(S.SEUIL_SIMILARITE == 0.75 and S.ETATS == ["idee", "echantillon", "approuvee", "verrouillee"], "seuil 0,75 et etats")
    ok(len(S.TESTS) == 19 and S.TESTS[13][0] == "11long", "test de capacite v2 : 19 lignes dont 11long")
    ok(os.environ.get("HF_HUB_OFFLINE") == "1", "hors ligne")
    # Meme standard que l'ancienne config de la serie (lue seulement si elle est encore la)
    ancienne = S.QWEN / "config-v02.json"
    if ancienne.exists():
        c = json.loads(ancienne.read_text(encoding="utf-8"))
        ok(c["reference"] == S.ANNEXE_A and c["reference_syllabes"] == S.SYLLABES_ANNEXE_A and c["graine_texte"] == S.TEXTE_GRAINE, "identique a config-v02 : annexe A, syllabes, graine")
        ok(c["sondes"] == S.SONDES and c["prises_par_sonde"] == S.PRISES_PAR_SONDE and c["marge_crete_db"] == S.MARGE_CRETE_DB, "identique a config-v02 : sondes, marge de crete")
        ok([(t["code"], t["ligne"], t["nom"], t["texte"], t["texte_parle"], t["syllabes"]) for t in c["tests"]] == [tuple(t) for t in S.TESTS], "identique a config-v02 : test de capacite")
        ok(c["limites_connues"] == S.LIMITES_CONNUES and c["lignes_retirees"] == S.LIGNES_RETIREES, "identique a config-v02 : limites et lignes retirees")
    ok(S.plage_f0("Smooth mid-range voice, mellow and even", "H") == [85, 130], "plage f0 : « mellow » n'est pas « low »")
    ok(S.plage_f0("Warm, round mezzo-soprano", "F") == [180, 240], "plage f0 : mezzo avant soprano")
    # ---------------------------------------------------------------- regles rejouees sur la serie
    cat = S.modeles()
    ids = sorted(d.name for d in cat.iterdir() if d.is_dir() and (d / "fiche.json").exists()) if cat.exists() else []
    serie = []
    for vid in ids:
        f = json.loads((cat / vid / "fiche.json").read_text(encoding="utf-8"))
        g = f.get("graine") or {}
        if g.get("candidates"):
            serie.append((vid, f))
    ok(len(serie) >= 16, f"{len(serie)} voix de la serie avec leurs graines candidates mesurees")
    for vid, f in serie:
        g = f["graine"]
        cands = [dict(c, sim_max=max(c["sim_catalogue"].values()) if c.get("sim_catalogue") else None) for c in g["candidates"]]
        seed, _, valide = C.regle_graine(cands, S.plage_f0(f["description_physique"], vid[3]), int(vid[4:6]))
        ok(seed == g["seed_voicedesign"], f"{vid} : graine {seed} (serie : {g['seed_voicedesign']}){'' if valide else ' [aucune valide]'}")
    for vid in ids:
        sel = cat / vid / "recette" / "selection.json"
        f = json.loads((cat / vid / "fiche.json").read_text(encoding="utf-8"))
        if not sel.exists():
            continue
        s = json.loads(sel.read_text(encoding="utf-8"))
        prises = [dict(p) for p in s["prises_segments"]]
        attendu = {str(x["paragraphe_annexe_a"]): x["prise"] for x in f["reference"]["segments"] if x.get("paragraphe_annexe_a")}
        choix, _, _ = C.regle_segments(prises)
        ok(choix == attendu, f"{vid} : prises {choix == attendu and 'identiques' or (choix, attendu)}")
        n = C.regle_invite(s["sondage_resume"])
        ok(n == f["reference"]["prompt_retenu"]["segments"][0], f"{vid} : invite segment {n}")
    # ---------------------------------------------------------------- fusion
    anc = {"id": "VM-X", "etat": "echantillon", "personnage": {"voix": "x"}, "controle_2026_12_11": {"a": 1}, "utilisee_par": ["Mara"], "reference": {"vieux": 1}}
    out = fusionner(anc, {"id": "VM-X", "etat": "echantillon", "reference": {"neuf": 1}, "provenance": {"recette": S.VERSION_RECETTE}})
    ok(out["personnage"] == {"voix": "x"} and out["controle_2026_12_11"] == {"a": 1} and out["utilisee_par"] == ["Mara"], "fusion : cles inconnues gardees")
    ok(out["reference"] == {"neuf": 1} and out["provenance"]["recette"] == S.VERSION_RECETTE, "fusion : cles de la recette remplacees, provenance")
    ok(fusionner({"etat": "approuvee"}, {"etat": "echantillon"})["etat"] == "approuvee", "fusion : jamais de retour en arriere d'etat")
    # ---------------------------------------------------------------- definir, etat, essai (voix d'essai, travail temporaire)
    from .voix import ErreurRecette, Voix, definir
    from . import chaine as CH
    vid = "VM-F30-ESSAI-99"
    d = definir(vid, "Female voice, around 30 years old. Clear mezzo-soprano, clean texture. Neutral North American English accent.", "Femme, vers 30 ans.", "femme d'essai")
    ok(len(d["candidats"]) == S.CANDIDATES_GRAINE and (tmp / "travail" / vid / "voix.json").exists(), "definir : voix.json et 5 seeds candidates")
    try:
        definir(vid, "x"); ok(False, "definir deux fois : refuse")
    except ErreurRecette:
        ok(True, "definir deux fois : refuse")
    v = Voix(vid)
    ok([e["faite"] for e in CH.etat(v)] == [False] * 8, "etat : 8 etapes a faire")
    r = CH.executer("graines", vid, essai=True)
    ok(r["essai"] and not r["deja_faite"] and len(r["plan"]["sorties"]) == 5 and "-m recette graines" in r["commande"], "essai graines : 5 graines a produire, commande")
    r = CH.executer("segments", vid, essai=True)
    ok(not r["pret"] and any("graine" in m for m in r["plan"]["manque"]), "essai segments : attend la graine")
    r = CH.nouvelle_voix(vid, essai=True)
    ok(not r["fini"] and len(r["etapes"]) == 8 and all(e["statut"] == "a faire" for e in r["etapes"]), "nouvelle_voix --essai : 8 etapes a faire, rien lance")
    ok("torch" not in sys.modules and "qwen_tts" not in sys.modules, "essai : aucun modele, ni torch ni qwen_tts charges")
    try:
        CH.executer("maitre", "VM-H55-GRAVE-02", travail=str(tmp / "vide"))
        ok(False, "voix approuvee : refus")
    except ErreurRecette as e:
        ok("inconnue" in str(e) or "approuvee" in str(e), "voix sans definition ou approuvee : refus lisible")
    shutil.rmtree(tmp, ignore_errors=True)
    print(f"{len(ECHECS)} echec(s)" if ECHECS else "Tout est bon.")
    sys.exit(1 if ECHECS else 0)


if __name__ == "__main__":
    main()
