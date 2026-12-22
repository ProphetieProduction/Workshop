# -*- coding: utf-8 -*-
"""Outils audio de la recette : graines aleatoires, coupe des silences, ecriture WAV, sonie ffmpeg, chargement Qwen.
Repris tel quel de Tools/Integrations/Qwen3-TTS/voix_modeles.py et voix_modeles_v02.py (meme resultat audio)."""
import os
import re
import shutil
import subprocess
from pathlib import Path

from . import standard as S


def _ffmpeg():
    if os.environ.get("FFMPEG"):
        return os.environ["FFMPEG"]
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        pass
    d = S.ENGINE / "Outils" / "TripoSR" / ".venv" / "Lib" / "site-packages" / "imageio_ffmpeg" / "binaries"
    if d.is_dir():
        for f in sorted(d.iterdir()):
            if f.name.lower().startswith("ffmpeg") and f.suffix.lower() == ".exe":
                return str(f)
    return shutil.which("ffmpeg") or "ffmpeg"


FFMPEG = _ffmpeg()


def seed_all(s):
    import numpy as np
    import torch
    torch.manual_seed(s); torch.cuda.manual_seed_all(s); np.random.seed(s % (2**32))


def trim(x, sr, seuil_db=S.COUPE_SEUIL_DB, marge=S.COUPE_MARGE_S):
    """Coupe les silences du debut et de la fin (trames de 20 ms sous seuil_db dBFS), marge de 0,08 s."""
    import numpy as np
    n = int(sr * 0.02)
    if len(x) < n * 3:
        return x
    fr = len(x) // n
    rms = np.sqrt(np.mean(x[: fr * n].reshape(fr, n) ** 2, axis=1) + 1e-12)
    db = 20 * np.log10(rms)
    ok = np.where(db > seuil_db)[0]
    if len(ok) == 0:
        return x
    a = max(0, ok[0] * n - int(marge * sr)); b = min(len(x), (ok[-1] + 1) * n + int(marge * sr))
    return x[a:b]


def zeros(s):
    import numpy as np
    return np.zeros(int(round(S.SR * s)), dtype=np.float32)


def ecrire(path, x, sr=S.SR, subtype="PCM_24"):
    """WAV mono ; PCM 24 bits (borne a [-1, 1]) ou FLOAT (prises de travail, sans borne)."""
    import numpy as np
    import soundfile as sf
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(path), np.clip(x, -1, 1).astype(np.float32) if subtype != "FLOAT" else x.astype(np.float32), sr, subtype=subtype)


def lire(path):
    import soundfile as sf
    x, sr = sf.read(str(path), dtype="float32")
    return x, sr


def r128(path):
    """ffmpeg ebur128 : sonie integree (LUFS) et crete vraie (dBTP)."""
    r = subprocess.run([FFMPEG, "-hide_banner", "-nostats", "-i", str(path), "-af", "ebur128=peak=true", "-f", "null", "-"],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    resume = r.stderr[r.stderr.rfind("Summary:"):]
    i = re.search(r"I:\s+(-?[\d.]+|-inf) LUFS", resume); tp = re.search(r"Peak:\s+(-?[\d.]+|-inf) dBFS", resume)
    num = lambda m: float(m.group(1)) if m and m.group(1) != "-inf" else None  # noqa: E731
    return dict(lufs=num(i), crete_vraie_dbtp=num(tp))


def r128_segment(path, a, b):
    r = subprocess.run([FFMPEG, "-hide_banner", "-nostats", "-ss", str(a), "-to", str(b), "-i", str(path), "-af", "ebur128", "-f", "null", "-"],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    t = r.stderr[r.stderr.rfind("Summary:"):]; i = re.search(r"I:\s+(-?[\d.]+) LUFS", t)
    return float(i.group(1)) if i else None


def mp3(wav, sortie, debit="192k"):
    Path(sortie).parent.mkdir(parents=True, exist_ok=True)
    subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-i", str(wav), "-c:a", "libmp3lame", "-b:a", debit, str(sortie)], check=True)


def charger(chemin):
    """Un modele Qwen3-TTS local (VoiceDesign ou Base) sur la carte graphique, bfloat16, sdpa."""
    import torch
    from qwen_tts import Qwen3TTSModel
    return Qwen3TTSModel.from_pretrained(str(chemin), device_map="cuda:0", dtype=torch.bfloat16, attn_implementation=S.ATTENTION)


def machine():
    """Versions reelles du moteur pendant une etape GPU (provenance de la fiche)."""
    out = {}
    try:
        import torch
        out["torch"] = torch.__version__
        out["gpu"] = torch.cuda.get_device_name(0) if torch.cuda.is_available() else None
    except Exception:  # noqa: BLE001
        pass
    for m in ("qwen_tts", "transformers"):
        try:
            from importlib.metadata import version
            out[m] = version(m.replace("_", "-"))
        except Exception:  # noqa: BLE001
            out[m] = None
    return out
