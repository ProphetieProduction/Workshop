"""Voice Forge engine: a small local HTTP service that keeps the Chatterbox voice models on the GPU and says lines.

Started by Voice Forge (moteur.js) when a voice is first asked for, and left running in the background; it stops by
itself after RIEN_MINUTES without work (frees the graphics memory for Unreal). Local only (127.0.0.1), no account,
no key, nothing leaves the machine.

    .venv\\Scripts\\python.exe serveur_voix.py [port]        (default 47866)

GET  /etat  -> {"ok": true, "pret": bool, "langues": [...], "charge": "en"|"mtl"|null}
POST /dire  {"texte", "langue": "en"|"fr"|..., "reference": "<wav path or ''>", "emotion": 0.25..2, "rythme": 0.2..1,
             "prises": 1..4, "dossier": "<output folder>", "nom": "<file prefix>", "graine": int?}
         -> {"ok": true, "prises": [{"fichier", "duree", "graine"}], "secondes": float}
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

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 47866
RIEN_MINUTES = 20
VERROU = threading.Lock()   # one generation at a time on the GPU
ETAT = {"en": None, "mtl": None, "dernier": time.time(), "erreur": ""}
LANGUES_MTL = ["ar", "da", "de", "el", "en", "es", "fi", "fr", "he", "hi", "it", "ja", "ko", "ms", "nl", "no", "pl", "pt",
               "ru", "sv", "sw", "tr", "zh"]


def modele(langue):
    """English uses the English model (best quality); every other language the multilingual one. Loaded once."""
    import torch
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    if langue == "en":
        if ETAT["en"] is None:
            from chatterbox.tts import ChatterboxTTS
            ETAT["en"] = ChatterboxTTS.from_pretrained(device=dev)
        return ETAT["en"]
    if ETAT["mtl"] is None:
        from chatterbox.mtl_tts import ChatterboxMultilingualTTS
        ETAT["mtl"] = ChatterboxMultilingualTTS.from_pretrained(device=dev)
    return ETAT["mtl"]


def convertir(c):
    """Talk-repeat: Steve's recorded sentence (his acting, his rhythm), said again with the chosen voice's timbre."""
    import torch
    import torchaudio as ta
    source, cible = str(c.get("source", "")), str(c.get("cible", ""))
    if not os.path.isfile(source):
        raise ValueError("enregistrement introuvable : %s" % source)
    if not os.path.isfile(cible):
        raise ValueError("voix cible introuvable : %s" % cible)
    if ETAT.get("vc") is None:
        from chatterbox.vc import ChatterboxVC
        ETAT["vc"] = ChatterboxVC.from_pretrained("cuda" if torch.cuda.is_available() else "cpu")
    dossier = str(c.get("dossier", ""))
    nom = "".join(ch for ch in str(c.get("nom", "redit")) if ch.isalnum() or ch in "-_")[:40] or "redit"
    os.makedirs(dossier, exist_ok=True)
    t0 = time.time()
    w = ETAT["vc"].generate(audio=source, target_voice_path=cible)
    f = os.path.join(dossier, nom + ".wav")
    ta.save(f, w, ETAT["vc"].sr)
    return {"ok": True, "prises": [{"fichier": f, "duree": round(w.shape[-1] / ETAT["vc"].sr, 2), "graine": None}], "secondes": round(time.time() - t0, 2)}


def dire(c):
    import torch
    import torchaudio as ta
    texte = str(c.get("texte", "")).strip()[:600]
    if not texte:
        raise ValueError("texte vide")
    langue = str(c.get("langue", "en")).lower()[:5]
    if langue != "en" and langue not in LANGUES_MTL:
        raise ValueError("langue non prise en charge : %s" % langue)
    ref = str(c.get("reference", "") or "")
    if ref and not os.path.isfile(ref):
        raise ValueError("échantillon introuvable : %s" % ref)
    emotion = min(2.0, max(0.25, float(c.get("emotion", 0.5))))
    rythme = min(1.0, max(0.2, float(c.get("rythme", 0.5))))
    prises = min(4, max(1, int(c.get("prises", 1))))
    dossier = str(c.get("dossier", ""))
    nom = "".join(ch for ch in str(c.get("nom", "prise")) if ch.isalnum() or ch in "-_")[:40] or "prise"
    os.makedirs(dossier, exist_ok=True)
    m = modele(langue)
    out, t0 = [], time.time()
    for i in range(prises):
        graine = int(c["graine"]) + i if c.get("graine") is not None else random.randint(1, 2 ** 31 - 1)
        torch.manual_seed(graine)
        kw = dict(audio_prompt_path=ref or None, exaggeration=emotion, cfg_weight=rythme)
        if langue != "en":
            kw["language_id"] = langue
        w = m.generate(texte, **kw)
        f = os.path.join(dossier, "%s_%d.wav" % (nom, i + 1))
        ta.save(f, w, m.sr)
        out.append({"fichier": f, "duree": round(w.shape[-1] / m.sr, 2), "graine": graine})
    return {"ok": True, "prises": out, "secondes": round(time.time() - t0, 2)}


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
            return self.envoyer(200, {"ok": True, "pret": True, "charge": [k for k in ("en", "mtl") if ETAT[k] is not None],
                                      "langues": ["en"] + [x for x in LANGUES_MTL if x != "en"], "erreur": ETAT["erreur"]})
        self.envoyer(404, {"ok": False, "erreur": "introuvable"})

    def do_POST(self):
        if self.path not in ("/dire", "/convertir"):
            return self.envoyer(404, {"ok": False, "erreur": "introuvable"})
        try:
            n = int(self.headers.get("Content-Length", "0"))
            c = json.loads(self.rfile.read(n).decode("utf-8") or "{}")
            with VERROU, reserve("gpu", "voiceforge/serveur_voix"):
                ETAT["dernier"] = time.time()
                r = dire(c) if self.path == "/dire" else convertir(c)
                ETAT["dernier"] = time.time()
            self.envoyer(200, r)
        except Exception as e:  # the page shows the message
            ETAT["erreur"] = "%s: %s" % (type(e).__name__, e)
            self.envoyer(400, {"ok": False, "erreur": ETAT["erreur"]})


def veille():
    """Stops the service after RIEN_MINUTES without work: the GPU memory goes back to the other tools."""
    while True:
        time.sleep(30)
        if not VERROU.locked() and time.time() - ETAT["dernier"] > RIEN_MINUTES * 60:
            os._exit(0)


if __name__ == "__main__":
    threading.Thread(target=veille, daemon=True).start()
    print("moteur de voix sur http://127.0.0.1:%d" % PORT, flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Gestion).serve_forever()
