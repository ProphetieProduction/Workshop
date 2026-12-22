# -*- coding: utf-8 -*-
"""Le standard des voix modeles (v02, approuve par Steve le 11 dec. 2026), en code. Rien d'autre ne le garde.

Aucun import lourd ici (ni numpy ni torch) : l'interface lit ce module en une fraction de seconde (python -m recette standard).
Les chemins se reglent par l'environnement (essais) : GROK_CATALOGUE, VOICEFORGE_TRAVAIL, VOICEFORGE_PYTHON_GPU,
VOICEFORGE_PYTHON_MESURE, FFMPEG.
"""
import os
from pathlib import Path

# Hors ligne : les poids Qwen sont locaux, rien ne se telecharge pendant une recette.
os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

VERSION_RECETTE = "voiceforge-recette/1 (standard v02)"
STANDARD = "v02"
DATE_STANDARD = "2026-12-11"

# ---------------------------------------------------------------- chemins
ICI = Path(__file__).resolve().parent                     # Tools/Characters/VoiceForge/recette
VOICEFORGE = ICI.parent                                    # Outils/Workshop/VoiceForge
ENGINE = VOICEFORGE.parent.parent.parent                   # Grok_Engine
QWEN = ENGINE / "Tools" / "Integrations" / "Qwen3-TTS"                     # poids et .venv Qwen (hors git)
POIDS_VOICEDESIGN = QWEN / "modeles" / "Qwen3-TTS-12Hz-1.7B-VoiceDesign"
POIDS_BASE = QWEN / "modeles" / "Qwen3-TTS-12Hz-1.7B-Base"
REVISION_VOICEDESIGN = "5ecdb67327fd37bb2e042aab12ff7391903235d3"
REVISION_BASE = "fd4b254389122332181a7c3db7f27e918eec64e3"
# Interpretes : le GPU dans le .venv Qwen d'origine (torch 2.8, meme rendu que la serie) ; les mesures (Resemblyzer,
# faster-whisper, CPU) dans moteur/.venv-mesure. Chaque etape se relance d'elle-meme dans le bon (voir __main__.py).
PYTHON_GPU = Path(os.environ.get("VOICEFORGE_PYTHON_GPU") or QWEN / ".venv" / "Scripts" / "python.exe")
PYTHON_MESURE = Path(os.environ.get("VOICEFORGE_PYTHON_MESURE") or VOICEFORGE / "moteur" / ".venv-mesure" / "Scripts" / "python.exe")
# Anciennes configs de la serie (lecture seule) : on y retrouve la definition des voix deja faites quand <travail>/<ID>/voix.json manque.
CONFIGS_ANCIENNES = [QWEN / "config-serie.json", QWEN / "config-v02.json"]


def catalogue():
    return Path(os.environ.get("GROK_CATALOGUE") or ENGINE / "Catalog").resolve()


def modeles():
    """Catalog/Characters/Voices : un dossier par voix modele (<ID>/)."""
    voices = catalogue() / "Characters" / "Voices"
    # Older installations stored models in Base.
    if (voices / "Base").is_dir() and not any(voices.glob("VM-*/fiche.json")):
        return voices / "Base"
    return voices


def travail():
    """Dossier de travail des recettes (prises, analyses, choix ; hors git) : <donnees du Workshop>/voiceforge/recette."""
    return Path(os.environ.get("VOICEFORGE_TRAVAIL") or ENGINE / "Database" / "Taches" / "voiceforge" / "recette").resolve()


# ---------------------------------------------------------------- etats d'une voix modele
ETATS = ["idee", "echantillon", "approuvee", "verrouillee"]
ETATS_INTOUCHABLES = ["approuvee", "verrouillee"]   # la recette ne reecrit jamais les fichiers d'une voix dans ces etats

# ---------------------------------------------------------------- moteur
MOTEUR = "Qwen3-TTS"
TAILLE = "1.7B"
MOTEURS_ID = ["qwen3-tts-voicedesign", "qwen3-tts-base"]   # identifiants du panneau Moteurs (moteurs.js) : graine VoiceDesign, clonage Base
QWEN_TTS = "0.1.1"
LANGUE_MODELE = "English"
GEN = dict(max_new_tokens=900)          # echantillonnage : defauts du modele (temperature 0.9, top_k 50, top_p 1.0, rep. 1.05)
DTYPE = "bfloat16"
ATTENTION = "sdpa"
SR = 24000                               # sortie native du modele, mono
# Ajoute a la description physique pour la graine VoiceDesign : lecture neutre.
NEUTRE = " Calm, neutral, even reading pace, no emotion, close and clean studio recording."
COUPE_SEUIL_DB = -50.0                   # trim : trames de 20 ms sous ce seuil (dBFS) coupees au debut et a la fin
COUPE_MARGE_S = 0.08

# ---------------------------------------------------------------- textes
# Texte de la graine (paragraphe 0 de l'echantillon 1) : la graine VoiceDesign le lit ; c'est le segment 1 du maitre.
TEXTE_GRAINE = ("The morning train was quiet, and the old station clock showed a quarter past seven. A few travelers waited by "
                "the window, reading, drinking coffee, or simply watching the rain slide down the glass.")
SYLLABES_GRAINE = 48
# Annexe A : script_en_v1 (texte original de Grok Engine, 207 mots), en 6 paragraphes = segments 2 a 7 du maitre.
TEXTE_VERSION = "script_en_v1"
ANNEXE_A = [
    "The harbor was quiet just after sunrise, and a thin fog lay across the water. A few fishermen sat on the dock, mending their nets and sharing hot tea from a battered flask.",
    "The ferry leaves at six forty-five and returns at nine twenty. A ticket costs twelve dollars, or twenty-five for the round trip. Please bring exact change, and arrive at least ten minutes early.",
    "Doctor Halvik met Mara Quinlan at the corner of Fisher Street and Thirteenth Avenue. They discussed the thirty strange machines that were shipped through the northern gate last month.",
    "Would you rather walk along the river, or choose the quicker road through the hills? Either way, we should leave soon, because the weather is changing, and the evening light fades faster than most people expect.",
    "Strong winds brushed the brick walls of the old chemistry building. Behind a heavy wooden door, a young engineer carefully measured the width, length, and depth of a tiny glass tube, then wrote the results in a green notebook.",
    "Joy, courage, and a good cup of coffee can change a long, difficult day. When the noise outside finally faded, everyone around the table laughed, shook hands, and made a quick decision to meet again on Thursday.",
]
ANNEXE_A_MOTS = 207
SYLLABES_ANNEXE_A = [44, 46, 42, 48, 53, 53]
SEGMENTS_MAITRE = 1 + len(ANNEXE_A)      # graine (segment 1) + 6 segments clones par Base = 7

# ---------------------------------------------------------------- prises et maitre
CANDIDATES_GRAINE = 5                    # graines VoiceDesign candidates par voix nouvelle
PRISES_PAR_PARAGRAPHE = 4
SILENCE_DEBUT_S = 0.3
PAUSE_S = 0.45                           # entre deux segments
SILENCE_FIN_S = 1.0
MAITRE_DUREE_S = (75.0, 90.0)
MAITRE_FORMAT = dict(hz=SR, canaux=1, sous_type="PCM_24", bits=24)
CIBLE_LUFS = -23.0
CRETE_VRAIE_MAX_DBTP = -3.0              # gain seulement ; si les deux sont impossibles, la crete gagne
MARGE_CRETE_DB = 0.1
# Graines (seeds) de Base, comme la serie : segments, sondes, tests.
def seed_segment(seed, n, k): return seed + 1000 + 10 * n + k
def seed_sonde(seed, seg, q, k): return seed + 3000 + 100 * seg + 10 * q + k
def seed_test(seed, i): return seed + 2000 + i

# Sondage des invites : chaque segment du maitre (0,3 s + segment + 1 s) sert d'invite pour ces phrases, 2 prises chacune.
SONDES = ["The lights in the hallway stay on until the last train has left.",
          "Did anyone see where the blue van went after the storm?",
          "Bring the map, two lamps, and a little patience."]
SYLLABES_SONDES = [15, 14, 11]
PRISES_PAR_SONDE = 2

# ---------------------------------------------------------------- regles de tri (outils de choix, pas des seuils d'acceptation)
# Prises des paragraphes : rejet si l'erreur de mots depasse la meilleure du paragraphe, si un silence interne depasse 1,0 s,
# ou si le debit s'ecarte de plus de 20 % de la mediane de la voix ; parmi les restantes, la plus proche de la graine.
TRI_SEGMENTS = dict(silence_interne_max_s=1.0, ecart_debit_max=0.20)
# Invite : le segment dont les sondes ont la plus faible erreur de mots moyenne, puis la plus forte similarite moyenne a la graine.
# Graine : candidate valide si erreur de mots <= 0,03, duree 11 a 16 s, aucun silence interne >= 1 s, debit 3,3 a 4,35 syll/s
# (3,1 a partir de 70 ans), hauteur mediane dans la plage visee par la description, crete vraie <= -1,5 dBTP ; parmi les valides,
# celle dont la plus forte similarite avec les voix du catalogue (et les autres graines retenues) est la plus basse.
TRI_GRAINE = dict(wer_max=0.03, duree_s=(11.0, 16.0), silence_interne_max_s=1.0, debit=(3.3, 4.35), debit_min_70_ans=3.1,
                  crete_vraie_max_dbtp=-1.5)
# Plage de hauteur visee (Hz, mediane pyin) lue dans la description anglaise : premier mot-cle trouve, dans l'ordre.
PLAGES_F0 = {
    "H": [(("bass", "deep"), (75, 96)), (("tenor", "higher-pitched", "high-pitched"), (110, 200)),
          (("low-mid", "mid-low", "low baritone", "low"), (80, 110)), ((), (85, 130))],
    "F": [(("mezzo",), (180, 240)), (("upper-mid",), (175, 260)), (("alto", "low"), (140, 200)),
          (("soprano", "higher-pitched", "high-pitched", "bright"), (230, 340)), ((), (160, 280))],
}
SEUIL_SIMILARITE = 0.75                  # comparer : au-dessus, deux voix du catalogue sont signalees comme trop proches
OUTIL_SIMILARITE = "Resemblyzer 0.1.4 (cosinus, 16 kHz)"
OUTIL_ASR = "faster-whisper small.en (CPU, int8, beam 5)"
MODELE_ASR = "small.en"

# ---------------------------------------------------------------- test de capacite v2
# (code, ligne, nom, texte, texte parle pour l'ASR ou None, syllabes). 11long : deux paragraphes de l'annexe A (~30 s).
TESTS = [
    ("01_prise1", "01", "NEUTRAL", "The gate closes at midnight, so you'd better hurry.", None, 13),
    ("01_prise2", "01", "NEUTRAL", "The gate closes at midnight, so you'd better hurry.", None, 13),
    ("01_prise3", "01", "NEUTRAL", "The gate closes at midnight, so you'd better hurry.", None, 13),
    ("02_prise1", "02", "QUESTION", "Wait... you came all this way alone?", None, 8),
    ("02_prise2", "02", "QUESTION", "Wait... you came all this way alone?", None, 8),
    ("02_prise3", "02", "QUESTION", "Wait... you came all this way alone?", None, 8),
    ("03", "03", "ANGRY", "I told you not to touch that. Did you listen? No.", None, 12),
    ("05", "05", "SHOUT (limite)", "Get down! Everybody get down, now!", None, 9),
    ("09a", "09", "NUMBERS 4-7-B", "Unit 4-7-B, report to the north dock.", "Unit four seven B, report to the north dock.", 12),
    ("09b", "09", "NUMBERS 06:45", "The convoy leaves at 06:45.", "The convoy leaves at oh six forty five.", 10),
    ("09c", "09", "NUMBERS 3,200", "That will cost you 3,200 credits.", "That will cost you three thousand two hundred credits.", 12),
    ("10", "10", "NAMES", "Doctor Ysella Varn met Teodric Kallum outside the north station.", None, 18),
    ("11", "11", "LONG", "When the lights finally failed, we kept walking through the dark, following the sound of water, because it was the only thing left in that place that still seemed alive.", None, 39),
    ("11long", "11", "LONG 30 s", None, None, None),
    ("12a", "12", "BARKS", "Over here!", None, 3),
    ("12b", "12", "BARKS", "Contact left!", None, 3),
    ("12c", "12", "BARKS", "Reloading!", None, 3),
    ("12d", "12", "BARKS", "I'm hit!", None, 2),
    ("12e", "12", "BARKS", "Move up!", None, 2),
]
# 11long : deux paragraphes consecutifs de l'annexe A, autres que celui de l'invite (premiere paire qui convient).
PAIRES_11LONG = [(4, 5), (2, 3), (5, 6)]
LIMITES_CONNUES = {"04": "WHISPER : le clone d'une voix normale ne chuchote pas (mesure echantillon 1) ; kit de personnage",
                   "13": "EFFORTS : echec 4/4 a l'echantillon 1 ; kit de personnage (enregistrement de Steve puis conversion)"}
LIGNES_RETIREES = {"06": "SAD : feuille de personnage", "07": "HURRIED : feuille de personnage", "08": "SARCASM : feuille de personnage"}
# Ecoute MP3 : le maitre, puis ces lignes ; 1,2 s apres le maitre, 0,7 s entre les lignes, 192 kb/s.
ECOUTE = ["01_prise1", "02_prise1", "03", "09a", "09b", "09c", "10", "12a", "12b", "12c", "12d", "12e", "05"]

# ---------------------------------------------------------------- licence
LICENCE = {"outil": "Apache-2.0", "url": "https://github.com/QwenLM/Qwen3-TTS/blob/main/LICENSE", "verifiee_le": "2026-12-11",
           "copie": "licence/LICENCE-Qwen3-TTS-2026-12-11.md", "commercial": True, "declaration_ia_steam": True,
           "personne_reelle": False, "voix": "generee et originale (inventee par description)", "consentement": "sans objet (voix inventee)",
           "texte": "script_en_v1, texte original de Grok Engine (Sony, 11 dec. 2026)"}

# ---------------------------------------------------------------- etapes (ordre de nouvelle_voix ; type = interprete)
ETAPES = [
    ("graines", "gpu", "Graines VoiceDesign (candidates)"),
    ("choisir_graine", "mesure", "Choisir la graine"),
    ("segments", "gpu", "Segments Base (6 paragraphes x 4 prises)"),
    ("choisir_segments", "mesure", "Choisir les prises"),
    ("maitre", "gpu", "Maitre + gain + sondage des invites"),
    ("choisir_invite", "mesure", "Choisir l'invite"),
    ("test_capacite", "gpu", "Test de capacite v2"),
    ("fiche", "mesure", "Fiche, mesures, ecoute MP3"),
]
TYPE_ETAPE = {e: t for e, t, _ in ETAPES}
TYPE_ETAPE["comparer"] = "mesure"
ESSAIS_OOM = 6                           # nouvelle_voix : une etape GPU qui manque de memoire video est relancee (6 fois)
ATTENTE_OOM_S = 90


def plage_f0(description, sexe):
    """Plage de hauteur visee par la description (mots entiers : « mellow » n'est pas « low »)."""
    import re
    d = (description or "").lower()
    for mots, plage in PLAGES_F0.get(sexe, PLAGES_F0["H"]):
        if not mots or any(re.search(r"(?<![a-z])" + re.escape(m) + r"(?![a-z])", d) for m in mots):
            return list(plage)
    return None


def en_dict():
    """Le standard tel que l'interface l'affiche (python -m recette standard --json)."""
    return dict(version=VERSION_RECETTE, standard=STANDARD, date=DATE_STANDARD, moteur=MOTEUR, taille=TAILLE, moteurs=list(MOTEURS_ID), qwen_tts=QWEN_TTS,
                revision_voicedesign=REVISION_VOICEDESIGN, revision_base=REVISION_BASE, poids_voicedesign=str(POIDS_VOICEDESIGN),
                poids_base=str(POIDS_BASE), hors_ligne=os.environ.get("HF_HUB_OFFLINE") == "1",
                texte_graine=TEXTE_GRAINE, annexe_a=ANNEXE_A, annexe_a_mots=ANNEXE_A_MOTS, segments_maitre=SEGMENTS_MAITRE,
                candidates_graine=CANDIDATES_GRAINE, prises_par_paragraphe=PRISES_PAR_PARAGRAPHE, silences_s=dict(debut=SILENCE_DEBUT_S, entre=PAUSE_S, fin=SILENCE_FIN_S),
                maitre_duree_s=list(MAITRE_DUREE_S), maitre_format=MAITRE_FORMAT, cible_lufs=CIBLE_LUFS, crete_vraie_max_dbtp=CRETE_VRAIE_MAX_DBTP,
                tri_segments=TRI_SEGMENTS, tri_graine=TRI_GRAINE, plages_f0={k: [[list(m), list(p)] for m, p in v] for k, v in PLAGES_F0.items()},
                sondes=SONDES, prises_par_sonde=PRISES_PAR_SONDE, tests=[dict(code=t[0], ligne=t[1], nom=t[2], texte=t[3]) for t in TESTS],
                limites_connues=LIMITES_CONNUES, lignes_retirees=LIGNES_RETIREES, seuil_similarite=SEUIL_SIMILARITE, etats=ETATS,
                etapes=[dict(etape=e, type=t, nom=n) for e, t, n in ETAPES], catalogue=str(modeles()), travail=str(travail()),
                python_gpu=str(PYTHON_GPU), python_mesure=str(PYTHON_MESURE))
