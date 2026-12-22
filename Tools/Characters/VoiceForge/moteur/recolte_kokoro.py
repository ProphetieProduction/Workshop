"""Voice harvest, batch 1: every Kokoro-82M voice (hexgrad, Apache 2.0, voices included) in English, French, Spanish,
Italian and Portuguese becomes a Catalogue article: Catalog/Characters/Voices/<Femme|Homme>-<langue>-<Nom>-Kokoro/ with
demo.wav (the same line for every voice of a language, to compare by ear), fiche.json (licence, source, gender, accent,
the Kokoro voice id to say anything with it again). Status « a-valider »: Steve sorts them in the Catalogue tool.

    .venv-recolte\\Scripts\\python.exe recolte_kokoro.py <Catalog/Characters/Voices>      (skips articles that already exist)
"""
import datetime
import json
import os
import sys

import numpy as np
import soundfile as sf

VOIX = sys.argv[1]
# Kokoro voice ids: first letter = language (a American English, b British English, f French, e Spanish, i Italian,
# p Brazilian Portuguese), second = f(emale) / m(ale). From the model's VOICES.md.
LISTE = ("af_heart af_alloy af_aoede af_bella af_jessica af_kore af_nicole af_nova af_river af_sarah af_sky "
         "am_adam am_echo am_eric am_fenrir am_liam am_michael am_onyx am_puck am_santa "
         "bf_alice bf_emma bf_isabella bf_lily bm_daniel bm_fable bm_george bm_lewis "
         "ff_siwis ef_dora em_alex em_santa if_sara im_nicola pf_dora pm_alex pm_santa").split()
LANGUE = {"a": ("en", "EN-US", "anglais (États-Unis)"), "b": ("en", "EN-GB", "anglais (Royaume-Uni)"), "f": ("fr", "FR", "français (France)"),
          "e": ("es", "ES", "espagnol"), "i": ("it", "IT", "italien"), "p": ("pt", "PT-BR", "portugais (Brésil)")}
PHRASE = {
    "en": "Hey. You look like you've had a long night. Sit down, I'll get you something to drink.",
    "fr": "Salut. T'as l'air d'avoir passé une longue nuit. Assieds-toi, je te sers quelque chose à boire.",
    "es": "Oye. Parece que has tenido una noche larga. Siéntate, te traigo algo de beber.",
    "it": "Ehi. Sembra che tu abbia passato una lunga notte. Siediti, ti porto qualcosa da bere.",
    "pt": "Ei. Parece que você teve uma noite longa. Senta aí, vou te trazer algo para beber.",
}

from kokoro import KPipeline  # noqa: E402

pipes, faits, sautes = {}, 0, 0
for vid in LISTE:
    code, sexe = vid[0], vid[1]
    langue, etiquette, langue_nom = LANGUE[code]
    genre = "femme" if sexe == "f" else "homme"
    nom_voix = vid.split("_", 1)[1].capitalize()
    dossier = os.path.join(VOIX, "%s-%s-%s-Kokoro" % (genre.capitalize(), etiquette, nom_voix))
    if os.path.exists(dossier):
        sautes += 1
        continue
    if code not in pipes:
        pipes[code] = KPipeline(lang_code=code)
    morceaux = [a for _, _, a in pipes[code](PHRASE[langue], voice=vid, speed=1.0)]
    audio = np.concatenate([np.asarray(a) for a in morceaux])
    os.makedirs(os.path.join(dossier, "Essais"), exist_ok=True)
    sf.write(os.path.join(dossier, "demo.wav"), audio, 24000)
    jour = datetime.date.today().isoformat()
    fiche = {
        "id": "VO-KOKORO-" + vid.upper(), "nom": "%s · %s · %s (Kokoro)" % (genre.capitalize(), langue_nom, nom_voix),
        "rayon": "Voix", "type": "voix", "statut": "a-valider",
        "origine": "Récolte de voix libres (10 déc. 2026) : Kokoro-82M, voix « %s »" % vid,
        "licence": "Apache 2.0 (modèle et voix Kokoro-82M, hexgrad) : usage commercial permis",
        "source": "https://huggingface.co/hexgrad/Kokoro-82M",
        "genre": genre, "langue": langue, "accent": langue_nom,
        "moteur": "kokoro", "kokoro": {"voix": vid, "lang_code": code},
        "demo": "demo.wav", "reference": "demo.wav", "texte_demo": PHRASE[langue],
        "tags": [genre, langue, "kokoro"], "contextes": [], "corrections": [],
        "historique": [{"date": jour, "action": "creation (récolte Kokoro)"}],
    }
    with open(os.path.join(dossier, "fiche.json"), "w", encoding="utf-8") as f:
        json.dump(fiche, f, ensure_ascii=False, indent=1)
    faits += 1
    print("%-12s %5.1f s  %s" % (vid, len(audio) / 24000, os.path.basename(dossier)), flush=True)
print("FIN : %d voix ajoutées, %d déjà là" % (faits, sautes))
