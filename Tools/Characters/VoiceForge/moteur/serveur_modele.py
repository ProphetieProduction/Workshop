"""Voice Forge, the voice of a character: a local HTTP service that makes a catalogue model voice
(Catalog/Characters/Voices/Base/VM-*) say any line. Qwen3-TTS 1.7B Base (Apache 2.0) clones the voice from its retained
prompt (reference/<id>__prompt_retenu.wav and its text), exactly like the recipe that made the voices
(Voice Forge recette/, python -m recette: create_voice_clone_prompt(..., x_vector_only_mode=False), then
generate_voice_clone(..., **GEN) after seed_all(seed), silences trimmed). Started by Voice Forge (moteur.js) on first
need; stops by itself after RIEN_MINUTES without work, so the graphics memory goes back to Unreal.

    .venv-qwen\\Scripts\\python.exe serveur_modele.py [port]        (default 47868, or VOICEFORGE_MODELE_PORT)

GET  /etat     -> {"ok": true, "charge": bool, "appareil": "cuda"|"cpu"|null}
POST /cloner   {"prompt_wav", "prompt_texte", "texte", "langue": "en"|"fr"|..., "graine": int?, "dossier", "nom"}
           -> {"ok": true, "fichier", "duree", "graine", "appareil", "secondes"}   (WAV mono 24 kHz, the model's rate)

Graphics memory (RTX 3060 12 GB, often almost full): on CUDA out of memory, the CUDA cache is emptied, we wait
ATTENTE_OOM s and try again, up to ESSAIS_OOM times; then the service switches to the CPU (bfloat16, same model, loaded
once) for the rest of its life and says so (appareil: "cpu"). VOICEFORGE_MODELE_CPU=0 turns that fallback off (the
request then fails with a readable error, and the service stays usable). The base model clones a timbre: it takes no
acting direction (generate_voice_clone has no instruct parameter in qwen-tts 0.1.1).
"""
import gc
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

os.environ.setdefault("HF_HUB_OFFLINE", "1")
ICI = os.path.dirname(os.path.abspath(__file__))
# Single source of truth for the recipe: Voice Forge's recette package (importing it has no side effect, loads no model).
sys.path.insert(0, os.path.normpath(os.path.join(ICI, "..")))
from recette.standard import POIDS_BASE as BASE, GEN  # noqa: E402
from recette.audio import seed_all, trim  # noqa: E402
from serveur_design import LANGUES  # noqa: E402  (same language codes as the casting service)

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else int(os.environ.get("VOICEFORGE_MODELE_PORT", "47868"))
RIEN_MINUTES = 5
ESSAIS_OOM = 3
ATTENTE_OOM = 15
REPLI_CPU = os.environ.get("VOICEFORGE_MODELE_CPU", "1") != "0"
VERROU = threading.Lock()
ETAT = {"m": None, "appareil": None, "invites": {}, "dernier": time.time()}


def manque_memoire(e):
    import torch
    return isinstance(e, torch.cuda.OutOfMemoryError) or "out of memory" in str(e).lower()


def liberer():
    """Drops the model and the cached prompts (their tensors live on the model's device), then gives the memory back."""
    ETAT["m"] = None
    ETAT["invites"].clear()
    gc.collect()
    try:
        import torch
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception:
        pass


def modele():
    if ETAT["m"] is None:
        import torch
        from qwen_tts import Qwen3TTSModel
        app = ETAT["appareil"] or ("cuda" if torch.cuda.is_available() else "cpu")
        ETAT["m"] = Qwen3TTSModel.from_pretrained(str(BASE), device_map="cuda:0" if app == "cuda" else "cpu",
                                                  dtype=torch.bfloat16, attn_implementation="sdpa")
        ETAT["appareil"] = app
    return ETAT["m"]


def invite(m, wav, texte):
    """Clone prompt of a model voice, cached in memory per prompt file (and its text, and its date)."""
    import numpy as np
    import soundfile as sf
    cle = (os.path.normcase(os.path.abspath(wav)), texte, os.path.getmtime(wav))
    if cle not in ETAT["invites"]:
        x, sr = sf.read(wav, dtype="float32")
        if x.ndim > 1:
            x = np.mean(x, axis=1)
        ETAT["invites"][cle] = m.create_voice_clone_prompt(ref_audio=(x, sr), ref_text=texte, x_vector_only_mode=False)
    return ETAT["invites"][cle]


def generer(c, graine):
    m = modele()
    seed_all(graine)
    wavs, sr = m.generate_voice_clone(text=c["texte"], language=c["langue"], voice_clone_prompt=invite(m, c["prompt_wav"], c["prompt_texte"]), **GEN)
    return trim(wavs[0], sr), sr


def avec_repli(c, graine):
    """generer(), robust to a full graphics card: retries after emptying the cache, then the CPU (if allowed).
    Cleanup happens outside the except block, so the traceback no longer holds half-loaded tensors."""
    essai = 0
    while True:
        try:
            return generer(c, graine)
        except Exception as e:
            if not manque_memoire(e):
                raise
            message = str(e)[:300]
        # out of memory: drop everything this service holds on the card (a CPU model is reloaded on the next try)
        liberer()
        if ETAT["appareil"] == "cpu":
            raise MemoryError("not enough memory, even on the CPU: " + message)
        essai += 1
        if essai > ESSAIS_OOM:
            ETAT["appareil"] = None
            if not REPLI_CPU:
                raise RuntimeError("graphics card full (CUDA out of memory, %d tries); CPU fallback disabled (VOICEFORGE_MODELE_CPU=0)" % essai)
            print("CUDA out of memory after %d tries: switching to the CPU" % essai, flush=True)
            ETAT["appareil"] = "cpu"
            continue
        print("CUDA out of memory (try %d/%d), waiting %d s" % (essai, ESSAIS_OOM, ATTENTE_OOM), flush=True)
        time.sleep(ATTENTE_OOM)


def cloner(c):
    import soundfile as sf
    wav = str(c.get("prompt_wav", ""))
    ptexte = str(c.get("prompt_texte", "")).strip()[:2000]
    texte = str(c.get("texte", "")).strip()[:600]
    if not wav.lower().endswith(".wav") or not os.path.isfile(wav):
        raise ValueError("prompt_wav: no such WAV file")
    if not ptexte or not texte:
        raise ValueError("prompt_texte and texte are required")
    dossier = str(c.get("dossier", ""))
    if not dossier:
        raise ValueError("dossier is required")
    nom = "".join(ch for ch in str(c.get("nom", "modele")) if ch.isalnum() or ch in "-_")[:40] or "modele"
    langue = LANGUES.get(str(c.get("langue") or "en").lower()[:2], "English")
    graine = int(c["graine"]) if c.get("graine") is not None else random.randint(1, 2 ** 31 - 1)
    os.makedirs(dossier, exist_ok=True)
    t0 = time.time()
    x, sr = avec_repli({"prompt_wav": wav, "prompt_texte": ptexte, "texte": texte, "langue": langue}, graine)
    f = os.path.join(dossier, nom + ".wav")
    sf.write(f, x, sr, subtype="PCM_24")
    return {"ok": True, "fichier": f, "duree": round(len(x) / sr, 2), "graine": graine, "appareil": ETAT["appareil"],
            "secondes": round(time.time() - t0, 2)}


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
        if self.path.startswith("/etat"):
            return self.envoyer(200, {"ok": True, "charge": ETAT["m"] is not None, "appareil": ETAT["appareil"]})
        self.envoyer(404, {"ok": False})

    def do_POST(self):
        if self.path != "/cloner":
            return self.envoyer(404, {"ok": False, "erreur": "not found"})
        try:
            n = int(self.headers.get("Content-Length", "0"))
            c = json.loads(self.rfile.read(n).decode("utf-8") or "{}")
            with VERROU, reserve("gpu", "voiceforge/serveur_modele"):
                ETAT["dernier"] = time.time()
                try:
                    r = cloner(c)
                finally:
                    ETAT["dernier"] = time.time()
            self.envoyer(200, r)
        except Exception as e:
            self.envoyer(400, {"ok": False, "erreur": "%s: %s" % (type(e).__name__, str(e)[:500])})


def veille():
    while True:
        time.sleep(20)
        if not VERROU.locked() and time.time() - ETAT["dernier"] > RIEN_MINUTES * 60:
            os._exit(0)


if __name__ == "__main__":
    threading.Thread(target=veille, daemon=True).start()
    print("voix modeles sur http://127.0.0.1:%d" % PORT, flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Gestion).serve_forever()
