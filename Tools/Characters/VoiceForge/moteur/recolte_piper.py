"""Voice harvest, batch 2: free Piper voices (rhasspy/piper-voices) in French and English. Only voices whose dataset licence allows a
game that is sold: CC0 (gilles) and CC BY 4.0 (siwis, mls: credit the source). Left out: tom (AGPL), upmc (CC BY-SA).
mls has 125 readers: each says the demo line, its gender is estimated from the pitch of its voice (marked "estimé"), and
the clearest ones are kept, as many women as men.

    .venv-recolte\\Scripts\\python.exe recolte_piper.py <Catalog/Characters/Voices> <models folder> [per gender, default 15]
"""
import datetime
import json
import os
import sys
import urllib.request
import wave

import numpy as np

VOIX, MODELES = sys.argv[1], sys.argv[2]
PAR_GENRE = int(sys.argv[3]) if len(sys.argv) > 3 else 15
BASE = "https://huggingface.co/rhasspy/piper-voices/resolve/main/"
PHRASES = {"fr": "Salut. T'as l'air d'avoir passé une longue nuit. Assieds-toi, je te sers quelque chose à boire.",
           "en": "Hey. You look like you've had a long night. Sit down, I'll get you something to drink."}
ACCENTS = {"fr": ("FR", "français (France)"), "en_GB": ("EN-GB", "anglais (Royaume-Uni)"), "en_US": ("EN-US", "anglais (États-Unis)")}
PHRASE = None
SOURCES = [
    # (key, path, licence, dataset, gender if single speaker)
    ("fr_FR-gilles-low", "fr/fr_FR/gilles/low", "CC0 (domaine public)", "https://www.kaggle.com/datasets/bryanpark/french-single-speaker-speech-dataset", "homme"),
    ("fr_FR-siwis-medium", "fr/fr_FR/siwis/medium", "CC BY 4.0 (créditer : SIWIS French Speech Synthesis Database)", "https://datashare.is.ed.ac.uk/handle/10283/2353", "femme"),
    ("fr_FR-mls-medium", "fr/fr_FR/mls/medium", "CC BY 4.0 (créditer : Multilingual LibriSpeech, OpenSLR 94)", "http://openslr.org/94/", None),
    ("en_US-ljspeech-high", "en/en_US/ljspeech/high", "domaine public (LJ Speech)", "https://keithito.com/LJ-Speech-Dataset/", "femme"),
    ("en_GB-vctk-medium", "en/en_GB/vctk/medium", "CC BY 4.0 (créditer : CSTR VCTK Corpus, University of Edinburgh)", "https://datashare.ed.ac.uk/handle/10283/3443", None),
]

from piper import PiperVoice, SynthesisConfig  # noqa: E402


def telecharger(cle, chemin):
    os.makedirs(MODELES, exist_ok=True)
    for ext in (".onnx", ".onnx.json"):
        f = os.path.join(MODELES, cle + ext)
        if not os.path.exists(f):
            urllib.request.urlretrieve(BASE + chemin + "/" + cle + ext, f)
    return os.path.join(MODELES, cle + ".onnx")


def dire(voix, f, locuteur=None):
    with wave.open(f, "wb") as w:
        voix.synthesize_wav(PHRASE[0], w, syn_config=SynthesisConfig(speaker_id=locuteur))
    with wave.open(f, "rb") as w:
        sr, n = w.getframerate(), w.getnframes()
        a = np.frombuffer(w.readframes(n), dtype=np.int16).astype(np.float32) / 32768
    return a, sr


def hauteur(a, sr):
    """Median pitch (Hz) of the voiced frames, by autocorrelation; 0 if nothing voiced."""
    t, pas, f0 = int(0.04 * sr), int(0.01 * sr), []
    seuil = 0.3 * np.sqrt(np.mean(a ** 2)) if len(a) else 0
    for i in range(0, len(a) - t, pas):
        x = a[i:i + t] - np.mean(a[i:i + t])
        if np.sqrt(np.mean(x ** 2)) < seuil:
            continue
        c = np.correlate(x, x, "full")[t - 1:]
        lo, hi = int(sr / 350), int(sr / 70)
        k = lo + int(np.argmax(c[lo:hi]))
        if c[k] > 0.35 * c[0]:
            f0.append(sr / k)
    return float(np.median(f0)) if f0 else 0.0


def article(nom_dossier, nom, genre, estime, cle, locuteur, licence, dataset, audio_tmp, lg="fr", acc="français (France)"):
    dossier = os.path.join(VOIX, nom_dossier)
    if os.path.exists(dossier):
        return False
    os.makedirs(os.path.join(dossier, "Essais"), exist_ok=True)
    os.replace(audio_tmp, os.path.join(dossier, "demo.wav"))
    fiche = {
        "id": "VO-PIPER-" + (cle + ("-%s" % locuteur if locuteur is not None else "")).upper(), "nom": nom,
        "rayon": "Voix", "type": "voix", "statut": "a-valider",
        "origine": "Récolte de voix libres (10 déc. 2026) : Piper, voix « %s »%s" % (cle, " , lecteur %s" % locuteur if locuteur is not None else ""),
        "licence": licence, "source": dataset, "modele": "https://huggingface.co/rhasspy/piper-voices",
        "genre": genre, "genre_estime": estime, "langue": lg, "accent": acc,
        "moteur": "piper", "piper": {"voix": cle, "locuteur": locuteur},
        "demo": "demo.wav", "reference": "demo.wav", "texte_demo": PHRASES[lg],
        "tags": [genre, lg, "piper"] + (["lecture"] if locuteur is not None else []), "contextes": [], "corrections": [],
        "historique": [{"date": datetime.date.today().isoformat(), "action": "creation (récolte Piper)"}],
    }
    with open(os.path.join(dossier, "fiche.json"), "w", encoding="utf-8") as f:
        json.dump(fiche, f, ensure_ascii=False, indent=1)
    return True


faits = 0
tmp = os.path.join(MODELES, "tmp")
os.makedirs(tmp, exist_ok=True)
for cle, chemin, licence, dataset, genre in SOURCES:
    lg = cle[:2]
    PHRASE = [PHRASES[lg]]
    TAG, ACC = ACCENTS["fr" if lg == "fr" else cle[:5]]
    voix = PiperVoice.load(telecharger(cle, chemin))
    court = cle.split("-")[1].capitalize()
    if genre:
        f = os.path.join(tmp, cle + ".wav")
        dire(voix, f)
        if article("%s-%s-%s-Piper" % (genre.capitalize(), TAG, court), "%s · %s · %s (Piper)" % (genre.capitalize(), ACC, court), genre, False, cle, None, licence, dataset, f, lg, ACC):
            faits += 1
            print(cle, genre, flush=True)
        continue
    cfg = json.load(open(os.path.join(MODELES, cle + ".onnx.json"), encoding="utf-8"))
    noms = {v: k for k, v in cfg.get("speaker_id_map", {}).items()}
    mesures = []
    for sid in range(cfg.get("num_speakers", 1)):
        f = os.path.join(tmp, "%s-%d.wav" % (cle, sid))
        a, sr = dire(voix, f, sid)
        mesures.append((hauteur(a, sr), sid, f))
    mesures = [m for m in mesures if m[0] > 0]
    hommes = sorted([m for m in mesures if m[0] < 150])[:PAR_GENRE]                       # the deepest, clearly male
    femmes = sorted([m for m in mesures if m[0] > 185], key=lambda m: -m[0])[:PAR_GENRE]  # the highest, clearly female
    for genre_m, lot in (("homme", hommes), ("femme", femmes)):
        for f0, sid, f in lot:
            lecteur = noms.get(sid, str(sid))
            if article("%s-%s-%s-%s-Piper" % (genre_m.capitalize(), TAG, court, lecteur), "%s · %s · lecteur %s %s (Piper)" % (genre_m.capitalize(), ACC, court.upper(), lecteur),
                       genre_m, True, cle, sid, licence, dataset, f, lg, ACC):
                faits += 1
                print("%s %s %s %.0f Hz" % (cle, lecteur, genre_m, f0), flush=True)
print("FIN : %d voix ajoutées (%d lecteurs mesurés)" % (faits, len(mesures) if 'mesures' in dir() else 0))
