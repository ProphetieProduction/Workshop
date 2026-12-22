# -*- coding: utf-8 -*-
"""Critère A6 du lot 5b. Python de ComfyUI (numpy, PIL). Pas de torch, pas de scipy.

La méthode qui sert est detecter_pieces. Sur les deux photos d'essai le modèle
local répond (methode « modele », raison_repli vide). Le test saute, avec une
raison écrite, si la carte a moins de 3 Go libres.

Vérité terrain : essai-lot5a/verite_terrain.json (polygones en % de l'image).
"""
import base64
import io
import json
import os
import subprocess
import sys
import tempfile

_ICI = os.path.dirname(os.path.abspath(__file__))
if _ICI not in sys.path:
    sys.path.insert(0, _ICI)

import crazythreads_lib as C  # noqa: E402  (bibliothèque standard seulement : pas de numpy ici)


def _relancer_avec_comfy():
    """Lot 5c : n'importe quel Python. Si numpy ou PIL manque (le Python d'Unreal), le test se relance avec le
    Python de ComfyUI (C._py_segmenter(), donc _PY_COMFY ou CT_PY_COMFY) en passant ses arguments, et rend le code
    de sortie du fils. Si ce Python manque, le test se saute avec une raison écrite."""
    try:
        import numpy  # noqa: F401
        import PIL  # noqa: F401
        return None
    except ImportError as e:
        manque = str(e)
    py = C._py_segmenter()
    if os.environ.get("CT_SEG_RELANCE"):
        print("ECHEC test_segmentation : %s, même dans le Python relancé (%s)" % (manque, sys.executable))
        return 1
    if not os.path.isfile(py):
        print("SAUT test_segmentation : %s dans %s, et le Python de ComfyUI est absent (%s)" % (manque, sys.executable, py))
        return 0
    print("RELANCE test_segmentation : %s dans %s ; relancé avec %s" % (manque, sys.executable, py))
    sys.stdout.flush()
    env = dict(os.environ, CT_SEG_RELANCE="1")
    # -I ignore PYTHONIOENCODING : -X utf8 garde la même sortie que le Python de ComfyUI lancé directement.
    return subprocess.call([py, "-I", "-X", "utf8", os.path.abspath(__file__)] + sys.argv[1:], env=env)


if __name__ == "__main__":
    _code = _relancer_avec_comfy()
    if _code is not None:
        sys.exit(_code)

import numpy as np  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402

VERITE = os.path.join(_ICI, "essai-lot5a", "verite_terrain.json")
ATTENDU = (
    ("tshirt_boxer_reference.jpg", ("Haut", "SousVetementBas")),
    ("personne_tshirt_short.jpg", ("Haut", "Bas", "Chaussures")),
)
IOU_MIN = {"Chaussures": 0.80}

echecs = []


def dire(ok, message):
    print(("ok   " if ok else "ECHEC ") + message)
    if not ok:
        echecs.append(message)


def gpu_libre_mio():
    try:
        r = subprocess.run(
            ["nvidia-smi", "--query-gpu=memory.free", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=20,
        )
    except (OSError, subprocess.TimeoutExpired) as e:
        print("SAUT test_segmentation : nvidia-smi indisponible (%s)" % e)
        return None
    if r.returncode != 0 or not r.stdout.strip():
        print("SAUT test_segmentation : nvidia-smi n'a pas rendu la mémoire libre")
        return None
    try:
        return int(r.stdout.strip().splitlines()[0].strip())
    except ValueError:
        print("SAUT test_segmentation : mémoire GPU illisible (%s)" % r.stdout.strip()[:80])
        return None


def raster(polys, W, H):
    im = Image.new("L", (W, H), 0)
    dr = ImageDraw.Draw(im)
    for poly in polys or []:
        pts = [(x / 100.0 * W, y / 100.0 * H) for x, y in poly]
        if len(pts) >= 3:
            dr.polygon(pts, fill=255)
    return np.asarray(im) > 0


def poser(piece, W, H):
    im = Image.open(io.BytesIO(base64.b64decode(piece["decoupe"]))).convert("RGBA")
    arr = np.asarray(im)
    z = piece["zone"]
    x0 = int(round(float(z["x"]) / 100.0 * W))
    y0 = int(round(float(z["y"]) / 100.0 * H))
    h, w = arr.shape[:2]
    alpha = np.zeros((H, W), np.uint8)
    y1, x1 = min(H, y0 + h), min(W, x0 + w)
    alpha[max(0, y0):y1, max(0, x0):x1] = arr[: y1 - max(0, y0), : x1 - max(0, x0), 3]
    return alpha, arr


def voisins(m):
    haut = np.zeros_like(m); haut[1:] = m[:-1]
    bas = np.zeros_like(m); bas[:-1] = m[1:]
    gauche = np.zeros_like(m); gauche[:, 1:] = m[:, :-1]
    droite = np.zeros_like(m); droite[:, :-1] = m[:, 1:]
    return haut, bas, gauche, droite


def perimetre(m):
    haut, bas, gauche, droite = voisins(m)
    return int((m & ~(haut & bas & gauche & droite)).sum())


def composantes(m):
    ys, xs = np.nonzero(m)
    n = len(ys)
    if n == 0:
        return []
    parent = np.arange(n)

    def trouver(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    index = -np.ones(m.shape, np.int32)
    index[ys, xs] = np.arange(n)
    for i, (y, x) in enumerate(zip(ys, xs)):
        if y > 0 and m[y - 1, x]:
            parent[trouver(i)] = trouver(int(index[y - 1, x]))
        if x > 0 and m[y, x - 1]:
            parent[trouver(i)] = trouver(int(index[y, x - 1]))
    tailles = {}
    for i in range(n):
        r = trouver(i)
        tailles[r] = tailles.get(r, 0) + 1
    return sorted(tailles.values(), reverse=True)


def trous(m):
    H, W = m.shape
    vu = np.zeros((H, W), np.bool_)
    pile = []
    for x in range(W):
        for y in (0, H - 1):
            if not m[y, x]:
                vu[y, x] = True
                pile.append((y, x))
    for y in range(H):
        for x in (0, W - 1):
            if not m[y, x] and not vu[y, x]:
                vu[y, x] = True
                pile.append((y, x))
    while pile:
        y, x = pile.pop()
        for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= ny < H and 0 <= nx < W and not m[ny, nx] and not vu[ny, nx]:
                vu[ny, nx] = True
                pile.append((ny, nx))
    return int((~m & ~vu).sum())


def iou(a, b):
    union = np.logical_or(a, b).sum()
    return float(np.logical_and(a, b).sum()) / float(union) if union else 0.0


def juger(fichier, attendus, doc, photo):
    H, W = photo.shape[:2]
    r = C.detecter_pieces(photo=os.path.join(_ICI, "essai-lot5a", fichier))
    dire(r.get("methode") == "modele" and r.get("raison_repli") == "",
         "%s methode=%s raison=%r" % (fichier, r.get("methode"), r.get("raison_repli")))
    par = {}
    for p in r.get("pieces") or []:
        par.setdefault(p.get("emplacement"), []).append(p)
        if "Boxer gris" in str(p.get("nom") or ""):
            dire(False, "%s nom interdit %r" % (fichier, p.get("nom")))
    dire(list(par) == list(attendus) or set(par) == set(attendus) and all(len(par[e]) == 1 for e in attendus),
         "%s pièces %s" % (fichier, sorted(par)))
    vt = doc["photos"][fichier]
    gt = {e["emplacement"]: raster(e["polygones"], W, H) for e in vt["pieces"]}
    bras = raster(vt.get("bras_sous_manche"), W, H)
    peau = raster(vt.get("peau"), W, H)
    for g in gt.values():
        peau = peau & ~g
    ref = np.median(photo[peau].astype(np.float32), axis=0) if peau.any() else None
    masques = {}
    for empl in attendus:
        if empl not in par or len(par[empl]) != 1 or empl not in gt:
            dire(False, "%s manque %s" % (fichier, empl))
            continue
        p = par[empl][0]
        alpha, crop = poser(p, W, H)
        m = alpha > 0
        masques[empl] = m
        g = gt[empl]
        aire_m, aire_g = int(m.sum()), int(g.sum())
        comps = composantes(m)
        solide = comps[0] / float(sum(comps)) if comps else 0.0
        nt = trous(m)
        pm, pg = perimetre(m), perimetre(g)
        ratio_p = ((pm * pm) / max(1, aire_m)) / ((pg * pg) / max(1, aire_g)) if pg else 99.0
        med = np.median(photo[m].astype(np.float32), axis=0) if m.any() else np.zeros(3)
        if ref is not None and m.any():
            pix = photo[m].astype(np.float32)
            peau_pct = float((np.linalg.norm(pix - ref, axis=1) < np.linalg.norm(pix - med, axis=1)).mean())
        else:
            peau_pct = 1.0
        bras_n = int(np.logical_and(m, bras).sum()) if empl == "Haut" else 0
        haut, bas, gauche, droite = voisins(m)
        bord = m & ~(haut & bas & gauche & droite)
        mou_dehors = int(np.logical_and((alpha > 0) & (alpha < 255), ~bord).sum())
        cote = min(crop.shape[0], crop.shape[1])
        touche = bool(crop[:, :, 3][0].any() and crop[:, :, 3][-1].any()
                      and crop[:, :, 3][:, 0].any() and crop[:, :, 3][:, -1].any())
        rec = iou(m, g)
        seuil = IOU_MIN.get(empl, 0.90)
        aire_r = aire_m / max(1, aire_g)
        dire(rec >= seuil, "%s %s IoU %.4f (min %.2f)" % (fichier, empl, rec, seuil))
        dire(0.85 <= aire_r <= 1.15, "%s %s aire %.4f" % (fichier, empl, aire_r))
        dire(peau_pct < 0.02, "%s %s peau %.4f" % (fichier, empl, peau_pct))
        dire(bras_n == 0, "%s %s bras %d" % (fichier, empl, bras_n))
        dire(solide >= 0.97, "%s %s solide %.4f" % (fichier, empl, solide))
        dire(nt / max(1, aire_m) <= 0.002, "%s %s trous %d" % (fichier, empl, nt))
        dire(ratio_p <= 1.5, "%s %s périmètre²/aire %.3f" % (fichier, empl, ratio_p))
        dire(cote >= 80 and touche and mou_dehors == 0,
             "%s %s découpe côté %d bord %d" % (fichier, empl, cote, mou_dehors))
    cles = [e for e in attendus if e in masques]
    for i in range(len(cles)):
        for j in range(i + 1, len(cles)):
            rec = iou(masques[cles[i]], masques[cles[j]])
            dire(rec <= 0.02, "%s IoU %s/%s %.4f" % (fichier, cles[i], cles[j], rec))


def aucune_piece():
    # Lot 5c, 2.3 : un dossier à soi (mkdtemp), effacé à la fin ; plus de nom fixe dans %TEMP%.
    dossier = tempfile.mkdtemp(prefix="lot5c-seg-")
    chemin = os.path.join(dossier, "uni.png")
    try:
        Image.new("RGB", (480, 640), (200, 200, 200)).save(chemin)
        r = C.detecter_pieces(photo=chemin)
        dire(r.get("raison_repli") == "aucune_piece",
             "image unie raison=%r pièces=%d" % (r.get("raison_repli"), len(r.get("pieces") or [])))
    finally:
        import shutil
        shutil.rmtree(dossier, ignore_errors=True)


def main():
    libre = gpu_libre_mio()
    if libre is None:
        return 0
    if libre < 3000:
        print("SAUT test_segmentation : mémoire GPU libre %d Mio, il en faut 3000" % libre)
        return 0
    os.environ.pop("CT_SANS_SEGFORMER", None)
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    doc = json.load(open(VERITE, encoding="utf-8"))
    for fichier, attendus in ATTENDU:
        photo = np.asarray(Image.open(os.path.join(_ICI, "essai-lot5a", fichier)).convert("RGB"))
        juger(fichier, attendus, doc, photo)
    aucune_piece()
    print("%d échec(s)" % len(echecs))
    return 1 if echecs else 0


if __name__ == "__main__":
    sys.exit(main())
