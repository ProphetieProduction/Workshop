"""Voice Forge casting engine: a local HTTP service that makes a NEW voice from a description (Qwen3-TTS VoiceDesign,
Apache 2.0, on the GPU). Started by Voice Forge (moteur.js) when a casting is asked for; stops by itself after
RIEN_MINUTES without work, so the graphics memory goes back to the studio engine and to Unreal.

    .venv-qwen\\Scripts\\python.exe serveur_design.py [port]        (default 47867)

GET  /etat     -> {"ok": true}
POST /dessiner {"description", "langue": "fr"|"en"|..., "texte", "dossier", "nom", "graine": int?}
           -> {"ok": true, "fichier", "duree", "graine", "secondes"}
"""
import json
import os
import random
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "Workshop" / "Core"))
from materiel import reserve
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 47867
RIEN_MINUTES = 5
VERROU = threading.Lock()
ETAT = {"m": None, "dernier": time.time()}
LANGUES = {"fr": "French", "en": "English", "es": "Spanish", "it": "Italian", "de": "German", "pt": "Portuguese", "ja": "Japanese",
           "ko": "Korean", "ru": "Russian", "zh": "Chinese"}


def modele():
    if ETAT["m"] is None:
        import torch
        from qwen_tts import Qwen3TTSModel
        ETAT["m"] = Qwen3TTSModel.from_pretrained("Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign", device_map="cuda:0", dtype=torch.bfloat16)
    return ETAT["m"]


def dessiner(c):
    import soundfile as sf
    import torch
    desc = str(c.get("description", "")).strip()[:600]
    texte = str(c.get("texte", "")).strip()[:400]
    if not desc or not texte:
        raise ValueError("description et texte requis")
    langue = LANGUES.get(str(c.get("langue", "en")).lower()[:2], "English")
    dossier = str(c.get("dossier", ""))
    nom = "".join(ch for ch in str(c.get("nom", "casting")) if ch.isalnum() or ch in "-_")[:40] or "casting"
    os.makedirs(dossier, exist_ok=True)
    graine = int(c["graine"]) if c.get("graine") is not None else random.randint(1, 2 ** 31 - 1)
    torch.manual_seed(graine)
    t0 = time.time()
    wavs, sr = modele().generate_voice_design(text=texte, language=langue, instruct=desc)
    f = os.path.join(dossier, nom + ".wav")
    sf.write(f, wavs[0], sr)
    return {"ok": True, "fichier": f, "duree": round(len(wavs[0]) / sr, 2), "graine": graine, "secondes": round(time.time() - t0, 2)}


class Gestion(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def envoyer(self, code, o):
        b = json.dumps(o).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        self.envoyer(200, {"ok": True, "charge": ETAT["m"] is not None}) if self.path.startswith("/etat") else self.envoyer(404, {"ok": False})

    def do_POST(self):
        if self.path != "/dessiner":
            return self.envoyer(404, {"ok": False, "erreur": "introuvable"})
        try:
            n = int(self.headers.get("Content-Length", "0"))
            c = json.loads(self.rfile.read(n).decode("utf-8") or "{}")
            with VERROU, reserve("gpu", "voiceforge/serveur_design"):
                ETAT["dernier"] = time.time()
                r = dessiner(c)
                ETAT["dernier"] = time.time()
            self.envoyer(200, r)
        except Exception as e:
            self.envoyer(400, {"ok": False, "erreur": "%s: %s" % (type(e).__name__, e)})


def veille():
    while True:
        time.sleep(20)
        if not VERROU.locked() and time.time() - ETAT["dernier"] > RIEN_MINUTES * 60:
            os._exit(0)


if __name__ == "__main__":
    threading.Thread(target=veille, daemon=True).start()
    print("casting sur http://127.0.0.1:%d" % PORT, flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Gestion).serve_forever()
