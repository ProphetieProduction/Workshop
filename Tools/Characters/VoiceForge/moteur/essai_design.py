"""Check of the casting engine (Qwen3-TTS VoiceDesign): a voice made from a description, in French and in English.
Writes essai_design_*.wav next to this script and prints timings and graphics memory. .venv-qwen\\Scripts\\python.exe essai_design.py"""
import os
import time

import soundfile as sf
import torch

ICI = os.path.dirname(os.path.abspath(__file__))
print("torch", torch.__version__, "cuda", torch.cuda.is_available())
t = time.time()
from qwen_tts import Qwen3TTSModel  # noqa: E402
m = Qwen3TTSModel.from_pretrained("Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign", device_map="cuda:0", dtype=torch.bfloat16)
print("modèle chargé en %.1f s" % (time.time() - t))
essais = [
    ("fr", "French", "Salut toi. T'as l'air perdu ce soir. Tu cherches quelque chose, ou quelqu'un ?",
     "Une jeune femme d'environ 25 ans, voix douce et un peu rauque, sûre d'elle, taquine, légèrement séductrice."),
    ("en", "English", "Hey you. You look lost tonight. Looking for something, or someone?",
     "A gruff man in his fifties, deep raspy voice, tired cop who has seen too much, speaks slowly."),
]
for code, langue, texte, desc in essais:
    t = time.time()
    wavs, sr = m.generate_voice_design(text=texte, language=langue, instruct=desc)
    f = os.path.join(ICI, "essai_design_%s.wav" % code)
    sf.write(f, wavs[0], sr)
    print("%s : %.1f s de calcul, %.1f s de voix" % (code, time.time() - t, len(wavs[0]) / sr))
print("VRAM max %.1f Go" % (torch.cuda.max_memory_allocated() / 1e9))
