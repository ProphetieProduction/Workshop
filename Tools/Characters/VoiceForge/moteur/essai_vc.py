"""Check of talk-repeat (Chatterbox voice conversion): a recorded sentence said again by another voice.
Source: essai_design_en.wav (the old cop), target: essai_design_fr.wav (the young woman). Writes essai_vc.wav."""
import os
import time

import torch
import torchaudio as ta

ICI = os.path.dirname(os.path.abspath(__file__))
t = time.time()
from chatterbox.vc import ChatterboxVC  # noqa: E402
vc = ChatterboxVC.from_pretrained("cuda")
print("modèle de conversion chargé en %.1f s" % (time.time() - t))
t = time.time()
w = vc.generate(audio=os.path.join(ICI, "essai_design_en.wav"), target_voice_path=os.path.join(ICI, "essai_design_fr.wav"))
ta.save(os.path.join(ICI, "essai_vc.wav"), w, vc.sr)
print("conversion en %.1f s, %.1f s de voix ; VRAM max %.1f Go" % (time.time() - t, w.shape[-1] / vc.sr, torch.cuda.max_memory_allocated() / 1e9))
