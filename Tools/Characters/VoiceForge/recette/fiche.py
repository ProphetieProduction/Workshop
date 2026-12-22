# -*- coding: utf-8 -*-
"""fiche : mesure la feuille de capacite, compare au catalogue, puis ecrit fiche.json, fiche.md, recette/selection.json,
recette/mesures.json, l'ecoute MP3 et la licence. Deplace de Tools/Integrations/Qwen3-TTS/fiches_v02.py et de l'etape « final » d'analyse_v02.py.
Un fiche.json existant est FUSIONNE : les cles que la recette ne connait pas (ex. le bloc personnage de composition.js) restent.
La fiche enregistre sa provenance (moteur, revisions, versions reelles, etapes et leurs dates, choix auto ou manuels)."""
import hashlib
import shutil
import time

from . import standard as S
from .generation import long30
from .voix import ErreurRecette, ecrire_json, lire_json

MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def fr(x, n=2):
    return "—" if x is None else (f"{x:.{n}f}".replace(".", ",") if isinstance(x, float) else str(x))


def date_fr(d):
    return f"{int(d[8:])} {MOIS[int(d[5:7]) - 1]} {d[:4]}"


def plan_fiche(v):
    ent = [v.maitre(), v.prompt_retenu(), v.graine_catalogue(), v.dossier / "maitre.json", v.dossier / "tests.json", v.dossier / "analyse-segments.json",
           v.dossier / "analyse-sondage.json"] + [v.test(t[0]) for t in S.TESTS]
    ent = [dict(chemin=str(p), existe=p.exists()) for p in ent]
    sorties = [v.catalogue / "fiche.json", v.catalogue / "fiche.md", v.catalogue / "recette" / "selection.json", v.catalogue / "recette" / "mesures.json",
               v.ecoute(), v.dossier / "analyse-final.json", v.dossier / "comparer.json"]
    return dict(entrees=ent, sorties=[dict(chemin=str(p), existe=p.exists()) for p in sorties], manque=[f"absent : {e['chemin']}" for e in ent if not e["existe"]])


def fait_fiche(v):
    from .choix import plus_recent
    f = v.fiche()
    return bool(f and (f.get("provenance") or {}).get("recette")) and v.ecoute().exists() and plus_recent(
        v.catalogue / "fiche.json", v.dossier / "tests.json", v.dossier / "analyse-sondage.json", v.dossier / "analyse-segments.json")


def mesurer_final(v):
    """Feuille de capacite : duree, sonie, crete, similarite (graine, maitre), hauteur, erreur de mots, debit ; stabilite 01/02."""
    from . import audio as A
    from . import mesure as M
    srd = lire_json(v.dossier / "analyse-sondage.json"); mref = srd["maitre"]
    ge = M.emb(M.load16(v.graine_catalogue())); E = M.emb(M.load16(v.maitre()))
    tj = lire_json(v.dossier / "tests.json"); lignes = {}
    for code, ligne, nom, texte0, parle, syl in S.TESTS:
        p = v.test(code); y = M.load16(p); h = M.transcrire(y)
        texte = tj["textes"][code]
        if code == "11long":
            syl = sum(S.SYLLABES_ANNEXE_A[i] for i, p_ in enumerate(S.ANNEXE_A) if p_ in texte)
        r = dict(ligne=ligne, nom=nom, texte=texte, duree_s=round(len(y) / 16000, 2), **A.r128(p),
                 sim_graine=M.cos(M.emb(y), ge), sim_maitre=M.cos(M.emb(y), E), f0=M.f0(y), asr=h,
                 wer=M.wer(parle or texte, h), syll_s=round(syl / (len(y) / 16000), 2) if syl else None)
        if ligne == "09": r["note"] = "a valider a l'ecoute (l'ASR ecrit les chiffres a sa facon)"
        if code == "11long":
            r["fenetres_10s_sim_graine"] = [M.cos(M.emb(w), ge) for w in M.fenetres(y)]
        r["ecart_sonie_vs_reference_lu"] = round(r["lufs"] - mref["lufs"], 1) if r["lufs"] is not None and mref.get("lufs") is not None else None
        lignes[code] = r
    stab = {}
    for l in ("01", "02"):
        xs = [lignes[f"{l}_prise{i}"] for i in (1, 2, 3)]
        stab[l] = dict(sim_graine=[x["sim_graine"] for x in xs], ecart_sim_max=round(max(x["sim_graine"] for x in xs) - min(x["sim_graine"] for x in xs), 3),
                       lufs=[x["lufs"] for x in xs], ecart_lufs_max=round(max(x["lufs"] for x in xs) - min(x["lufs"] for x in xs), 1),
                       f0=[x["f0"] for x in xs], wer=[x["wer"] for x in xs])
    out = dict(lignes=lignes, stabilite=stab, date=time.strftime("%Y-%m-%d %H:%M:%S"))
    ecrire_json(v.dossier / "analyse-final.json", out)
    return out


def ecoute(v):
    """MP3 d'ecoute : le maitre en entier, 1,2 s, puis les lignes du standard separees de 0,7 s (192 kb/s)."""
    import numpy as np
    from . import audio as A
    parts = [A.lire(v.maitre())[0], np.zeros(int(S.SR * 1.2), np.float32)]
    for c in S.ECOUTE:
        parts += [A.lire(v.test(c))[0], np.zeros(int(S.SR * 0.7), np.float32)]
    tmp = v.dossier / f"_{v.id}_ecoute.wav"
    A.ecrire(tmp, np.concatenate(parts), S.SR)
    A.mp3(tmp, v.ecoute()); tmp.unlink()
    return v.ecoute()


def _licence(v):
    lic = v.catalogue / "licence"
    if lic.exists():
        return
    for d in sorted(S.modeles().iterdir()):
        src = d / "licence"
        if d.name != v.id and (src / S.LICENCE["copie"].split("/")[-1]).exists():
            shutil.copytree(src, lic)
            return
    raise ErreurRecette("aucune copie de la licence Qwen3-TTS trouvee au catalogue (licence/" + S.LICENCE["copie"].split("/")[-1] + ")")


def _versions_mesure():
    out = {}
    from importlib.metadata import version
    for m in ("resemblyzer", "faster-whisper", "librosa"):
        try:
            out[m] = version(m)
        except Exception:  # noqa: BLE001
            out[m] = None
    return out


def fusionner(ancienne, neuf):
    """fiche.json reecrit : les cles que la recette ne connait pas (bloc personnage de composition.js, controles, approbation,
    utilisee_par...) restent telles quelles ; les cles de la recette sont remplacees. Etat : echantillon (jamais de retour en
    arriere : une voix approuvee ou verrouillee n'arrive pas ici, Voix.proteger l'arrete avant)."""
    out = dict(ancienne or {})
    for k, x in neuf.items():
        out[k] = x
    out.setdefault("utilisee_par", [])
    out.setdefault("approbation", {"approuvee_avec": [], "testee_aussi_avec": [], "portabilite": "non testee : aucun second outil de clonage local installe", "valide_par": None, "date": None})
    out.setdefault("reference_fr", None)
    if (ancienne or {}).get("etat") in S.ETATS_INTOUCHABLES:
        out["etat"] = ancienne["etat"]
    return out


def fiche(v):
    p = plan_fiche(v)
    if p["manque"]:
        raise ErreurRecette(" ; ".join(p["manque"][:4]) + (" ..." if len(p["manque"]) > 4 else ""))
    v.proteger("fiche.json")
    import numpy as np
    import soundfile as sf
    from .comparer import comparer
    F = mesurer_final(v)
    C = comparer(v)
    vid, d, src, D = v.id, v.catalogue, v.source, v.d or {}
    seed = v.seed()
    SEG = lire_json(v.dossier / "analyse-segments.json"); SON = lire_json(v.dossier / "analyse-sondage.json")
    GRA = lire_json(v.dossier / "analyse-graines.json") or {}
    mj = lire_json(v.dossier / "maitre.json"); tj = lire_json(v.dossier / "tests.json")
    ancienne = v.fiche() or {}
    date = time.strftime("%Y-%m-%d")
    desc_en, desc_fr = D.get("description", ""), D.get("description_fr", "")
    court, accent = D.get("nom_court", "") or ancienne.get("nom_court", ""), D.get("accent", "North American")
    cands = GRA.get("candidates") or ((ancienne.get("graine") or {}).get("candidates") or [])
    choix_g = lire_json(v.dossier / "choix-graine.json") or {}
    if not src:
        _licence(v)
    M_, S_ = SON["maitre"], SON
    ref, pr = v.maitre(), v.prompt_retenu()
    info = sf.info(str(ref)); n_inv = v.choix_invite()
    autres = C["maitres"]; proche = C["plus_proche"]
    prises = SEG["prises"]; ret = [x for x in prises if x.get("choisie", x.get("retenue"))]
    sims_seg = [x["sim_graine"] for x in sorted(ret, key=lambda x: x["n"])]
    L = F["lignes"]
    machine = tj.get("machine") or mj.get("machine") or {}

    def simseg(x):
        return 1.0 if x["role"] == "graine_voicedesign" else next(q["sim_graine"] for q in ret if q["n"] == x["paragraphe_annexe_a"])

    def res(code):
        return {k: L[code][k] for k in ("duree_s", "lufs", "crete_vraie_dbtp", "sim_graine", "sim_maitre", "wer", "asr", "syll_s", "ecart_sonie_vs_reference_lu", "f0") if k in L[code]}

    if src:
        pourquoi = "C'est le clip VoiceDesign que Steve a approuve, la source du timbre ; sans lui le maitre ferait moins de 75 s (Base lit a ~4 syll/s). Il lit le texte de la graine et non l'annexe A : la transcription exacte est donc graine + annexe A complete."
        note_desc = "description de la voix source gardee telle quelle (timbre deja approuve)"
    else:
        pourquoi = "Le standard met la graine VoiceDesign en segment 1 : c'est la source du timbre, et sans elle le maitre ferait moins de 75 s (Base lit a ~4 syll/s). Elle lit le texte de la graine et non l'annexe A : la transcription exacte est donc graine + annexe A complete."
        note_desc = "voix nouvelle : description physique seulement, sans adjectif de debit ni d'energie (standard v02)"
    journal = v.journal()
    manuels = {e: j for e, j in journal.items() if j.get("par") in ("manuel", "garde")}
    neuf = {
        "schema": "voix-modele/1", "id": vid, "version_fiche": 1, "etat": "echantillon",
        "remplace_l_essai": src, "nom_court": court, "description_physique": desc_en, "description_fr": desc_fr,
        "langue": "en", "accent": accent,
        "reference": {
            "fichier": f"reference/{vid}__reference.wav", "sha256": sha(ref), "duree_s": round(info.frames / info.samplerate, 2),
            "format": {"hz": info.samplerate, "bits": 24 if info.subtype == "PCM_24" else info.subtype, "canaux": info.channels, "conteneur": "wav"},
            "sonie_lufs_integree": M_["lufs"], "crete_vraie_dbtp": M_["crete_vraie_dbtp"],
            "gain_applique_db": mj["gain_db"], "crete_a_gagne": mj["crete_a_gagne"],
            "ecart_cible_lufs": round(M_["lufs"] - S.CIBLE_LUFS, 1) if M_.get("lufs") is not None else None,
            "plancher_bruit_dbfs": M_["plancher_bruit_db"], "plancher_note": "moyenne des 10 % de fenetres de 50 ms les plus calmes hors silence numerique",
            "debit_syll_par_s": M_["debit_syll_s_avec_pauses"], "debit_syll_par_s_parole_seule": M_["debit_syll_s_parole"],
            "silences_s": {"debut": S.SILENCE_DEBUT_S, "entre_segments": S.PAUSE_S, "fin": S.SILENCE_FIN_S, "note": "plus ~0,08 s de marge de coupe de chaque cote de chaque segment"},
            "texte_version": "graine + " + S.TEXTE_VERSION, "transcription_exacte": " ".join(x["texte"] for x in mj["segments"]),
            "segments": [{"n": s["n"], "role": s["role"], "paragraphe_annexe_a": s["paragraphe_annexe_a"], "prise": s["prise"], "debut_s": s["debut_s"], "fin_s": s["fin_s"], "texte": s["texte"],
                          "sim_graine": simseg(s), "debit_syll_s": M_["debit_syll_s_par_segment"][s["n"] - 1], "sonie_lufs": M_["sonie_par_segment_lufs"][s["n"] - 1]} for s in mj["segments"]],
            "prompt_retenu": {"segments": [n_inv], "fichier": f"reference/{vid}__prompt_retenu.wav", "sha256": sha(pr),
                              "duree_s": round(sf.info(str(pr)).frames / S.SR, 2), "texte": mj["segments"][n_inv - 1]["texte"], "role": mj["segments"][n_inv - 1]["role"],
                              "choisi_par": f"sondage {len(mj['segments'])} segments x {len(S.SONDES)} phrases x {S.PRISES_PAR_SONDE} prises (erreur de mots moyenne, puis similarite moyenne avec la graine)"
                                            + (" ; choix manuel" if "choisir_invite" in manuels else "") + " ; ecoute de Steve a venir",
                              "date": date},
            "wer_asr_vs_texte": M_["wer"], "asr": S.OUTIL_ASR,
            "similarite": {"outil": S.OUTIL_SIMILARITE, "maitre_vs_graine": M_["sim_maitre_graine"],
                           "segments_vs_graine": sims_seg, "segments_moy": round(float(np.mean(sims_seg)), 3), "segments_min": min(sims_seg),
                           "fenetres_10s_vs_graine": M_["fenetres_10s_sim_graine"], "fenetres_10s_partie_base_vs_graine": M_["fenetres_10s_base_sim_graine"],
                           "fenetres_moy": round(float(np.mean(M_["fenetres_10s_base_sim_graine"])), 3), "fenetres_min": min(M_["fenetres_10s_base_sim_graine"]),
                           "note": "segments et fenetres : partie lue par Base seulement (la graine contre elle-meme vaudrait 1)"},
            "hauteur_mediane_hz_fenetres_10s": M_["fenetres_10s_f0"], "hauteur_graine_hz": SEG.get("graine_f0"),
        },
        "graine": {"role": "segment 1 du maitre et invite source des segments 2 a 7", "fichier": "recette/graine.wav", "sha256": sha(v.graine_catalogue()),
                   "copie_de": f"{src}/recette/graine.wav" if src else f"<travail>/{vid}/graines/s{seed}.wav", "texte": S.TEXTE_GRAINE, "seed_voicedesign": seed,
                   **({} if src else {"candidates": cands, "plage_f0_visee": v.plage_f0(), "choix": {k: choix_g.get(k) for k in ("par", "regle", "toutes_regles", "date") if k in choix_g}}),
                   "pourquoi_dans_maitre": pourquoi},
        "recette": {"outil": S.MOTEUR, "taille": S.TAILLE, "qwen_tts": machine.get("qwen_tts") or S.QWEN_TTS, "torch": machine.get("torch"), "transformers": machine.get("transformers"),
                    "gpu": machine.get("gpu"), "revision_voicedesign": S.REVISION_VOICEDESIGN, "revision_base": S.REVISION_BASE,
                    "prompt_voicedesign": desc_en + S.NEUTRE, "note_description": note_desc,
                    "graine_voicedesign": seed, "seeds_base": {"segments": f"{seed}+1000+10*n+k", "sondes": f"{seed}+3000+100*seg+10*q+k", "tests": f"{seed}+2000+i"},
                    "reglages": {"max_new_tokens": S.GEN["max_new_tokens"], "dtype": S.DTYPE, "attention": S.ATTENTION, "echantillonnage": "defauts du modele (temperature 0.9, top_k 50, top_p 1.0, repetition_penalty 1.05)", "langue": S.LANGUE_MODELE},
                    "prises_par_segment": S.PRISES_PAR_PARAGRAPHE, "script": "Tools/Characters/VoiceForge/recette (python -m recette)",
                    "definition": f"<travail>/{vid}/voix.json", "choix_prises": mj.get("choix_segments")},
        "capacite": {"voir": "test/", "invite": "prompt_retenu", "lignes": {c: res(c) for c in L}, "stabilite": F["stabilite"],
                     "limites_connues": S.LIMITES_CONNUES, "lignes_retirees": S.LIGNES_RETIREES, "texte_11long": tj["textes"]["11long"]},
        "distinction": {"plus_proche": proche, "similarite_croisee": autres.get(proche), "toutes": autres, "graines": C["graines"],
                        "seuil": S.SEUIL_SIMILARITE, "trop_proches": C["trop_proches"], "outil": "Resemblyzer, maitre contre maitre"},
        "licence": dict(S.LICENCE, modele=f"Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign {S.REVISION_VOICEDESIGN[:7]} (graine), Qwen/Qwen3-TTS-12Hz-1.7B-Base {S.REVISION_BASE[:7]} (clonage), qwen-tts {machine.get('qwen_tts') or S.QWEN_TTS}"),
        "provenance": {"outil": "Voice Forge", "recette": S.VERSION_RECETTE, "standard": S.STANDARD, "moteur": f"{S.MOTEUR} {S.TAILLE}", "moteurs": S.MOTEURS_ID,
                       "modeles": {"voicedesign": {"poids": "Tools/Integrations/Qwen3-TTS/modeles/Qwen3-TTS-12Hz-1.7B-VoiceDesign", "revision": S.REVISION_VOICEDESIGN},
                                   "base": {"poids": "Tools/Integrations/Qwen3-TTS/modeles/Qwen3-TTS-12Hz-1.7B-Base", "revision": S.REVISION_BASE}},
                       "machine": machine, "hors_ligne": True, "mesures": dict(_versions_mesure(), similarite=S.OUTIL_SIMILARITE, asr=S.OUTIL_ASR),
                       "etapes": journal, "choix_manuels": sorted(manuels), "commande": f"python -m recette nouvelle_voix --voix {vid}",
                       "fiche_ecrite_le": time.strftime("%Y-%m-%d %H:%M:%S")},
    }
    fiche_out = fusionner(ancienne, neuf)
    (d / "recette").mkdir(parents=True, exist_ok=True)
    ecrire_json(d / "fiche.json", fiche_out)
    rej = [x for x in prises if x.get("rejets")]
    ecrire_json(d / "recette" / "selection.json", {"regle": "rejet si erreur de mots > meilleure du paragraphe, silence interne > 1,0 s, ou debit a plus de 20 % de la mediane de la voix ; puis plus proche de la graine (Resemblyzer)",
                                                   "prises_segments": prises, "sondage_resume": S_["sondage"], "sondes": S_["sondes"]})
    ecrire_json(d / "recette" / "mesures.json", {"maitre": M_, "maitre_assemblage": mj, "capacite": F["lignes"], "stabilite": F["stabilite"],
                                                 "comparer": C})
    mp3 = ecoute(v)
    _fiche_md(v, fiche_out, mj, tj, M_, S_, F, SEG, rej, proche, autres, n_inv, cands, seed, date)
    v.noter("fiche", etat=fiche_out["etat"], trop_proches=C["trop_proches"])
    return dict(fiche=str(d / "fiche.json"), ecoute=str(mp3), etat=fiche_out["etat"], plus_proche=proche, trop_proches=C["trop_proches"])


def _fiche_md(v, fiche, mj, tj, M_, S_, F, SEG, rej, proche, autres, n_inv, cands, seed, date):
    vid, src = v.id, v.source
    L, st = F["lignes"], F["stabilite"]
    prises = SEG["prises"]; ret = [x for x in prises if x.get("choisie", x.get("retenue"))]

    def simseg(x):
        return 1.0 if x["role"] == "graine_voicedesign" else next(q["sim_graine"] for q in ret if q["n"] == x["paragraphe_annexe_a"])
    if src:
        timbre = f"celui de `{src}` : sa graine VoiceDesign (seed {seed}) sert d'invite à Base, avec son texte."
    else:
        def smax(c):
            return c.get("sim_max") if c.get("sim_max") is not None else (max(c["sim_catalogue"].values()) if c.get("sim_catalogue") else None)
        cmd = "; ".join(f"seed {c['seed']} : erreur de mots {fr(c.get('wer'))}, {fr(c.get('f0'), 1)} Hz, {fr(c.get('syll_s'))} syll/s, similarité max. au catalogue {fr(smax(c), 3)}" for c in cands)
        par = (fiche["graine"].get("choix") or {}).get("par")
        timbre = (f"voix nouvelle, inventée par VoiceDesign à partir de la description physique (seed {seed}), qui lit le texte de la graine. "
                  f"{len(cands)} graines candidates ({cmd}). Retenue {'à la main dans Voice Forge' if par == 'manuel' else 'à la mesure, par les règles du standard'}.")
    lignes_md = "\n".join(f"| {c} | {fr(x['duree_s'])} s | {fr(x['lufs'], 1)} | {fr(x['crete_vraie_dbtp'], 1)} | {fr(x['sim_graine'], 3)} | {fr(x['wer'])} | {fr(x.get('syll_s'))} | {x['asr']} |" for c, x in L.items())
    seg_md = "\n".join(f"| {x['n']} | {'graine VoiceDesign' if x['role'] == 'graine_voicedesign' else 'Base, annexe A §' + str(x['paragraphe_annexe_a'])} | {x['prise'] or '—'} | {fr(x['debut_s'])} | {fr(x['fin_s'])} | {fr(simseg(x), 3)} | {fr(M_['debit_syll_s_par_segment'][x['n'] - 1])} | {fr(M_['sonie_par_segment_lufs'][x['n'] - 1], 1)} |" for x in mj["segments"])
    son_md = "\n".join(f"| {r['seg']}{' ← retenu' if r['seg'] == n_inv else ''} | {fr(r['duree_invite_s'])} s | {fr(r['wer_moy'], 3)} | {r['echecs']} | {fr(r['sim_graine_moy'], 3)} | {fr(r['sim_graine_min'], 3)} |" for r in S_["sondage"])
    rej_md = "\n".join(f"- annexe A §{x['n']}, prise {x['k']} : {' ; '.join(x['rejets'])}" for x in rej) or "- aucune"
    trop = fiche["distinction"]["trop_proches"]
    R = fiche["reference"]
    txt = f"""# {vid} : {fiche.get('nom_court', '')}

## Identité

- **ID** : `{vid}`{f" (remake de `{src}`)" if src else ""}
- **État** : {fiche['etat']}{" (en attente de l'écoute de Steve)" if fiche['etat'] == 'echantillon' else ''}
- **Description** : {fiche.get('description_fr', '')}
- **Langue et accent** : anglais, {fiche.get('accent', '')}
- **Utilisée par les personnages** : {', '.join(map(str, fiche.get('utilisee_par') or [])) or 'aucun'}

## Fichiers

- `reference/{vid}__reference.wav` : le maître ({fr(R['duree_s'])} s, mono, 24 kHz, PCM 24 bits). Segment 1 : la graine ; segments 2 à 7 : les 6 paragraphes de `script_en_v1` lus par Base. Seul traitement : coupe des silences et gain fixe de {fr(mj['gain_db'])} dB.
- `reference/{vid}__prompt_retenu.wav` : l'invite, le segment {n_inv} du maître avec ses silences ({fr(R['prompt_retenu']['duree_s'])} s). Texte : « {mj['segments'][n_inv - 1]['texte']} »
- `test/{vid}__capacite_NN.wav` : la feuille de capacité v2, clonée depuis `prompt_retenu`.
- `ecoute/{vid}__ecoute.mp3` : le maître en entier, puis 01, 02, 03, 09 (a, b, c), 10, 12 (a à e) et 05.
- `recette/` : `graine.wav`, `selection.json` (toutes les prises et le sondage), `mesures.json`.
- `licence/` : copie datée de la licence.

## Fabrication

- **Timbre** : {timbre}
- **Outil** : Voice Forge, onglet Fabrique (ou `python -m recette`), recette `{S.VERSION_RECETTE}` ; Qwen3-TTS 1.7B (VoiceDesign `{S.REVISION_VOICEDESIGN[:7]}`, Base `{S.REVISION_BASE[:7]}`). Provenance complète : `fiche.json`, bloc `provenance`.
- **Description donnée au modèle** : `{fiche.get('description_physique', '')}{S.NEUTRE}`

## Licence

- Apache 2.0 (code et poids de Qwen3-TTS), {S.LICENCE['url']}, vérifiée le {date_fr(S.LICENCE['verifiee_le'])}. Usage commercial : oui. Déclaration IA Steam : oui.
- Voix générée et originale, inventée par description ; elle n'appartient à personne. Texte lu : `script_en_v1`, texte original de Grok Engine.

## Le maître

| Mesure | Valeur |
|---|---|
| Durée | {fr(R['duree_s'])} s |
| Sonie intégrée | {fr(M_['lufs'], 1)} LUFS (cible −23) |
| Crête vraie | {fr(M_['crete_vraie_dbtp'], 1)} dBTP (max −3) |
| Gain appliqué | {fr(mj['gain_db'])} dB{' — la crête a gagné' if mj['crete_a_gagne'] else ''} |
| Plancher de bruit | {fr(M_['plancher_bruit_db'], 1)} dBFS |
| Débit | {fr(M_['debit_syll_s_avec_pauses'])} syll/s avec les pauses ; {fr(M_['debit_syll_s_parole'])} syll/s parole seule |
| Erreur de mots (ASR) | {fr(M_['wer'], 3)} |
| Similarité avec la graine (fenêtres de 10 s, partie Base) | moyenne {fr(R['similarite']['fenetres_moy'], 3)}, min {fr(R['similarite']['fenetres_min'], 3)} |
| Hauteur médiane par fenêtre de 10 s | {', '.join(fr(x, 1) for x in M_['fenetres_10s_f0'])} Hz (graine : {fr(SEG.get('graine_f0'), 1)} Hz) |

| Segment | Rôle | Prise | Début (s) | Fin (s) | Similarité avec la graine | Débit (syll/s) | Sonie (LUFS) |
|---|---|---|---|---|---|---|---|
{seg_md}

**Prises rejetées** :
{rej_md}

**Sondage des invites** :

| Segment | Durée de l'invite | Erreur de mots moy. | Échecs | Similarité moy. | Similarité min. |
|---|---|---|---|---|---|
{son_md}

## Feuille de capacité v2

| Ligne | Durée | Sonie (LUFS) | Crête vraie (dBTP) | Similarité | Erreur de mots | Débit (syll/s) | Transcription |
|---|---|---|---|---|---|---|---|
{lignes_md}

- **Stabilité** : ligne 01, écart de similarité {fr(st['01']['ecart_sim_max'], 3)} et de sonie {fr(st['01']['ecart_lufs_max'], 1)} LU sur 3 prises ; ligne 02, {fr(st['02']['ecart_sim_max'], 3)} et {fr(st['02']['ecart_lufs_max'], 1)} LU.
- **Ligne 11 longue** : « {tj['textes']['11long']} ».
- **Limites connues** : 04 chuchotement, 13 efforts : kits de personnage. Lignes 06, 07 et 08 : feuille de personnage.
- **Distinction** : la voix la plus proche est `{proche}` ({fr(autres.get(proche), 3)}, maître contre maître){'. Au-dessus du seuil de ' + fr(S.SEUIL_SIMILARITE) + ' : ' + ', '.join('`' + a + '`' for a in trop) if trop else ''}.
- **Verdict de Steve** :
"""
    (v.catalogue / "fiche.md").write_text(txt, encoding="utf-8")
