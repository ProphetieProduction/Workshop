"""First check of the local voice engine (Chatterbox): loads the models on the GPU, says one English and one French line,
writes the WAV files next to this script (essai_*.wav) and prints the timings. Run with .venv\\Scripts\\python.exe essai.py"""
import os
import time

import torch
import torchaudio as ta

ICI = os.path.dirname(os.path.abspath(__file__))
dev = "cuda" if torch.cuda.is_available() else "cpu"
print("device", dev)

t = time.time()
from chatterbox.tts import ChatterboxTTS  # noqa: E402
en = ChatterboxTTS.from_pretrained(device=dev)
print("modèle anglais chargé en %.1f s" % (time.time() - t))
t = time.time()
w = en.generate("I never sleep. They taught me I don't need to anymore.", exaggeration=0.6, cfg_weight=0.5)
ta.save(os.path.join(ICI, "essai_en.wav"), w, en.sr)
print("réplique anglaise en %.1f s (%.1f s de voix)" % (time.time() - t, w.shape[-1] / en.sr))

try:
    t = time.time()
    from chatterbox.mtl_tts import ChatterboxMultilingualTTS  # noqa: E402
    mtl = ChatterboxMultilingualTTS.from_pretrained(device=dev)
    print("modèle multilingue chargé en %.1f s" % (time.time() - t))
    t = time.time()
    w = mtl.generate("Salut, c'est moi. T'as l'air perdu, tu cherches quelque chose ?", language_id="fr", exaggeration=0.6)
    ta.save(os.path.join(ICI, "essai_fr.wav"), w, mtl.sr)
    print("réplique française en %.1f s (%.1f s de voix)" % (time.time() - t, w.shape[-1] / mtl.sr))
except Exception as e:  # the multilingual model may not be in this version
    print("multilingue :", type(e).__name__, e)
print("VRAM max %.1f Go" % (torch.cuda.max_memory_allocated() / 1e9 if dev == "cuda" else 0))
