# -*- coding: utf-8 -*-
"""Les mesures de la recette (CPU, moteur/.venv-mesure) : similarite de locuteur Resemblyzer, transcription faster-whisper
small.en, hauteur librosa (pyin), silences, plancher de bruit. Deplacees de Tools/Integrations/Qwen3-TTS/analyse_v02.py.
La similarite de Qwen distingue mal les voix (0,93-0,98 entre voix differentes) : on mesure avec Resemblyzer.
Les modeles se chargent au premier besoin, une fois par processus."""
import json
import re
from pathlib import Path

from . import standard as S

_ENC, _ASR = None, None


def dependances():
    """Ce qui manque a l'interprete courant pour mesurer (liste vide = tout est la)."""
    import importlib.util
    return [m for m in ("numpy", "librosa", "soundfile", "resemblyzer", "faster_whisper") if importlib.util.find_spec(m) is None]


def enc():
    global _ENC
    if _ENC is None:
        from resemblyzer import VoiceEncoder
        _ENC = VoiceEncoder("cpu", verbose=False)
    return _ENC


def asr():
    global _ASR
    if _ASR is None:
        from faster_whisper import WhisperModel
        try:
            _ASR = WhisperModel(S.MODELE_ASR, device="cpu", compute_type="int8", local_files_only=True)
        except Exception as e:  # noqa: BLE001
            from .voix import ErreurRecette
            raise ErreurRecette(f"modele de transcription {S.MODELE_ASR} absent (hors ligne) : lance une fois « python -m recette preparer » ({type(e).__name__})")
    return _ASR


def preparer():
    """Telecharge une fois le modele de transcription (faster-whisper small.en, MIT) ; ensuite tout tourne hors ligne."""
    import os
    os.environ["HF_HUB_OFFLINE"] = "0"
    from faster_whisper import WhisperModel
    WhisperModel(S.MODELE_ASR, device="cpu", compute_type="int8")
    enc()
    return dict(asr=S.MODELE_ASR, resemblyzer=True)


# ---------------------------------------------------------------- erreur de mots (texte normalise : nombres en lettres...)
UNITS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()
ORD = {"1st": "first", "2nd": "second", "3rd": "third", "13th": "thirteenth"}


def n2w(n):
    n = int(n)
    if n < 20: return UNITS[n]
    if n < 100: return TENS[n // 10] + ("" if n % 10 == 0 else " " + UNITS[n % 10])
    if n < 1000: return UNITS[n // 100] + " hundred" + ("" if n % 100 == 0 else " " + n2w(n % 100))
    return n2w(n // 1000) + " thousand" + ("" if n % 1000 == 0 else " " + n2w(n % 1000))


def norm(s):
    s = s.lower()
    s = re.sub(r"\bdr\.", "doctor", s); s = re.sub(r"\bst\.", "street", s)
    for k, v in ORD.items(): s = re.sub(rf"\b{k}\b", v, s)
    s = re.sub(r"\$(\d+)", lambda m: m.group(1) + " dollars", s)
    s = re.sub(r"\b0?(\d{1,2})[:.](\d{2})\b", lambda m: n2w(m.group(1)) + " " + n2w(m.group(2)), s)
    s = re.sub(r"(\d),(\d{3})", r"\1\2", s)
    s = re.sub(r"\d+", lambda m: " " + n2w(m.group(0)) + " ", s)
    return re.sub(r"[^a-z' ]", " ", s.replace("-", " ")).split()


def wer(ref, hyp):
    import numpy as np
    r, h = norm(ref), norm(hyp); d = np.arange(len(h) + 1)
    for i in range(1, len(r) + 1):
        prev, d[0] = d.copy(), i
        for j in range(1, len(h) + 1): d[j] = min(prev[j] + 1, d[j - 1] + 1, prev[j - 1] + (r[i - 1] != h[j - 1]))
    return round(float(d[len(h)]) / max(1, len(r)), 3)


# ---------------------------------------------------------------- audio a 16 kHz
def load16(p):
    import librosa
    return librosa.load(str(p), sr=16000)[0]


def emb(y):
    from resemblyzer import preprocess_wav
    return enc().embed_utterance(preprocess_wav(y, 16000))


def cos(a, b):
    import numpy as np
    return round(float(a @ b / (np.linalg.norm(a) * np.linalg.norm(b))), 3)


def f0(y):
    import librosa
    import numpy as np
    f, _, _ = librosa.pyin(y, fmin=60, fmax=500, sr=16000); f = f[~np.isnan(f)]
    return round(float(np.median(f)), 1) if len(f) else None


def transcrire(y):
    import numpy as np
    seg, _ = asr().transcribe(y.astype(np.float32), beam_size=5, language="en")
    return " ".join(s.text for s in seg).strip()


def trous(y, sr=16000):
    """Plus long silence interne (trames 20 ms sous -45 dB relatif a la crete RMS)."""
    import numpy as np
    n = int(sr * 0.02); fr = len(y) // n
    db = 20 * np.log10(np.sqrt(np.mean(y[: fr * n].reshape(fr, n) ** 2, axis=1)) + 1e-9); db -= db.max()
    act = np.where(db > -45)[0]
    if len(act) < 2: return 0.0
    return round(float(np.max(np.diff(act)) - 1) * 0.02, 2)


def plancher(y, sr=16000):
    import numpy as np
    n = int(sr * 0.05); fr = len(y) // n
    db = np.sort(20 * np.log10(np.sqrt(np.mean(y[: fr * n].reshape(fr, n) ** 2, axis=1)) + 1e-12))
    voix = db[db > -90]  # hors silence numerique
    return round(float(np.mean(voix[: max(1, len(voix) // 10)])), 1) if len(voix) else None


def fenetres(y, debut=0):
    return [y[i:i + 160000] for i in range(debut, len(y) - 80000, 160000)]


# ---------------------------------------------------------------- empreintes du catalogue (cache par taille + date)
class Empreintes:
    """Empreintes Resemblyzer de fichiers, gardees dans <travail>/_empreintes.json (recalculees si le fichier change)."""

    def __init__(self, racine_travail):
        self.p = Path(racine_travail) / "_empreintes.json"
        try:
            self.c = json.loads(self.p.read_text(encoding="utf-8")) if self.p.exists() else {}
        except ValueError:
            self.c = {}
        self.change = False

    def de(self, f):
        import numpy as np
        f = Path(f); st = f.stat(); cle = str(f.resolve()).lower(); sig = f"{st.st_size}:{int(st.st_mtime)}"
        e = self.c.get(cle)
        if e and e.get("sig") == sig:
            return np.array(e["v"], dtype=np.float32)
        v = emb(load16(f))
        self.c[cle] = dict(sig=sig, v=[round(float(x), 6) for x in v]); self.change = True
        return v

    def garder(self):
        if self.change:
            self.p.parent.mkdir(parents=True, exist_ok=True)
            self.p.write_text(json.dumps(self.c), encoding="utf-8")
            self.change = False
