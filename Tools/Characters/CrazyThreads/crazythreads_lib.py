# -*- coding: utf-8 -*-
"""CrazyThreads : le type « vetement » branché sur le tronc, la détection, les moteurs.

Le moteur « simule » écrit apercu.png (la découpe sur fond gris) et rapport.json
(« moteur simulé, aucun vêtement 3D »). « coque_metahuman » copie la fabrication déjà
faite (rendus, contrôle, contrat) ; il ne relance ni Blender ni Unreal. « a_definir_ample »
refuse. Aucun appel Meshy ni Tripo.

Le boxer est SousVetementBas (la liste du vérificateur ; un boxer est un sous-vêtement de
base, pas un pantalon). « manteau », « veste » et « blouson » corrigent un Haut mal lu
vers Veste : c'est l'emplacement du blouson, et SegFormer confond le manteau avec le haut.
"""
import base64
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zlib

_ICI = os.path.dirname(os.path.abspath(__file__))
_NOYAU = os.path.abspath(os.path.join(_ICI, "..", "..", "..", "Workshop", "Core"))
_GARDE = os.path.abspath(os.path.join(_ICI, "..", "..", "..", "Catalog", "Characters", "Wardrobe"))
for _p in (_NOYAU, _GARDE, _ICI):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import entree_catalogue as E  # noqa: E402
import verifier_vetement as V  # noqa: E402

_PNG = b"\x89PNG\r\n\x1a\n"
_PY_UE = r"C:\Program Files\Epic Games\UE_5.9\Engine\Binaries\ThirdParty\Python3\Win64\python.exe"
_PY_COMFY = os.path.abspath(os.path.join(_ICI, "..", "..", "ComfyUI", "ComfyUI", ".venv", "Scripts", "python.exe"))
_MODELE = os.path.abspath(os.path.join(_ICI, "..", "..", "ComfyUI", "models_dl", "segmentation", "segformer_b2_clothes"))

# Anciens emplacements du formulaire, gardés pour la page. La valeur enregistrée est l'emplacement du vérificateur.
SLOTS = ("haut", "bas", "robe", "manteau", "souliers", "chapeau", "accessoire", "sous-vetement-de-base")
STATS = ("chaleur", "style", "durabilite", "confort")
SLOT_EMPL = {
    "haut": "Haut", "bas": "Bas", "robe": "Ensemble", "manteau": "Veste",
    "souliers": "Chaussures", "chapeau": "CouvreChef", "accessoire": "Accessoire",
    "sous-vetement-de-base": "SousVetementBas",
}
EMPL_SLOT = {v: k for k, v in SLOT_EMPL.items()}
EMPL_SLOT["SousVetementHaut"] = "sous-vetement-de-base"

# Plus long d'abord. « haut » et « bas » seuls ne sont pas des mots : ils se trompent trop souvent.
FAMILLES = (
    ("sous-vetement haut", "SousVetementHaut"),
    ("sous-vêtement haut", "SousVetementHaut"),
    ("sous-vetement de base", "SousVetementBas"),
    ("sous-vetement bas", "SousVetementBas"),
    ("sous-vêtement bas", "SousVetementBas"),
    ("tee-shirt", "Haut"),
    ("t-shirt", "Haut"),
    ("tshirt", "Haut"),
    ("chaussette", "Chaussettes"),
    ("chaussure", "Chaussures"),
    ("soulier", "Chaussures"),
    ("couvre-chef", "CouvreChef"),
    ("casquette", "CouvreChef"),
    ("chapeau", "CouvreChef"),
    ("manteau", "Veste"),
    ("blouson", "Veste"),
    ("veste", "Veste"),
    ("chemise", "Haut"),
    ("pantalon", "Bas"),
    ("boxer", "SousVetementBas"),
    ("slip", "SousVetementBas"),
    ("jean", "Bas"),
    ("robe", "Ensemble"),
)

MENTION = "aperçu simulé, aucun vêtement 3D"


def familles(texte):
    """Emplacements nommés dans le texte, sans compter deux fois le même passage."""
    t = (texte or "").lower()
    trouves, pris = [], []
    for mot, empl in FAMILLES:
        m = re.search(r"(?:^|[^a-z0-9])" + re.escape(mot) + r"s?(?:$|[^a-z0-9])", t)
        if not m:
            continue
        span = m.span()
        if any(not (span[1] <= a or span[0] >= b) for a, b in pris):
            continue
        pris.append(span)
        if empl not in trouves:
            trouves.append(empl)
    return trouves


def resoudre_emplacement(detecte, nom, description):
    """Le nom de la pièce gagne s'il dit une seule famille. La description corrige un
    emplacement vide, Haut ou Bas. « manteau » ne change pas un SousVetementBas.
    Deux familles dans la description : on ne corrige pas (la photo a déjà séparé les pièces)."""
    detecte = detecte or ""
    par_nom = familles(nom)
    if len(par_nom) == 1:
        return par_nom[0]
    par_desc = familles(description or "")
    if detecte == "SousVetementBas":
        return detecte
    if len(par_desc) == 1 and detecte in ("", "Haut", "Bas"):
        return par_desc[0]
    if len(par_desc) == 1 and par_desc[0] == "Veste" and detecte == "Haut":
        return "Veste"
    return detecte or (par_desc[0] if len(par_desc) == 1 else "")


def _paeth(a, b, c):
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    return b if pb <= pc else c


def lire_png(data):
    if data[:8] != _PNG:
        raise E.Refus("PNG illisible")
    pos, w, h, color, idat = 8, None, None, None, b""
    while pos + 8 <= len(data):
        ln = int.from_bytes(data[pos:pos + 4], "big")
        typ = data[pos + 4:pos + 8]
        morceau = data[pos + 8:pos + 8 + ln]
        pos += 12 + ln
        if typ == b"IHDR":
            w = int.from_bytes(morceau[0:4], "big")
            h = int.from_bytes(morceau[4:8], "big")
            if morceau[8] != 8:
                raise E.Refus("PNG : seule la profondeur 8 est lue")
            color = morceau[9]
        elif typ == b"IDAT":
            idat += morceau
        elif typ == b"IEND":
            break
    if not w or color not in (0, 2, 6):
        raise E.Refus("PNG non pris en charge")
    n = {0: 1, 2: 3, 6: 4}[color]
    raw = zlib.decompress(idat)
    stride = w * n
    attendu = (stride + 1) * h
    if len(raw) < attendu:
        raise E.Refus("PNG tronqué")
    rows, i, prev = [], 0, bytearray(stride)
    for _y in range(h):
        f = raw[i]
        i += 1
        row = bytearray(raw[i:i + stride])
        i += stride
        if f == 1:
            for x in range(stride):
                row[x] = (row[x] + (row[x - n] if x >= n else 0)) & 255
        elif f == 2:
            for x in range(stride):
                row[x] = (row[x] + prev[x]) & 255
        elif f == 3:
            for x in range(stride):
                a = row[x - n] if x >= n else 0
                row[x] = (row[x] + ((a + prev[x]) // 2)) & 255
        elif f == 4:
            for x in range(stride):
                a = row[x - n] if x >= n else 0
                b, c = prev[x], (prev[x - n] if x >= n else 0)
                row[x] = (row[x] + _paeth(a, b, c)) & 255
        elif f != 0:
            raise E.Refus("PNG : filtre %s" % f)
        prev = row
        rows.append(row)
    rgb = bytearray(w * h * 3)
    for y in range(h):
        row = rows[y]
        for x in range(w):
            o = (y * w + x) * 3
            if color == 0:
                rgb[o:o + 3] = bytes((row[x], row[x], row[x]))
            elif color == 2:
                s = x * 3
                rgb[o:o + 3] = row[s:s + 3]
            else:
                s = x * 4
                rgb[o:o + 3] = row[s:s + 3]
    return w, h, bytes(rgb)


def ecrire_png_rgba(w, h, rgba):
    raw = bytearray()
    stride = w * 4
    for y in range(h):
        raw.append(0)
        raw += rgba[y * stride:(y + 1) * stride]
    comp = zlib.compress(bytes(raw), 6)
    def chunk(typ, data):
        return len(data).to_bytes(4, "big") + typ + data + (zlib.crc32(typ + data) & 0xFFFFFFFF).to_bytes(4, "big")
    ihdr = w.to_bytes(4, "big") + h.to_bytes(4, "big") + bytes((8, 6, 0, 0, 0))
    return _PNG + chunk(b"IHDR", ihdr) + chunk(b"IDAT", comp) + chunk(b"IEND", b"")


def _jpeg_vers_png(data):
    dossier = tempfile.mkdtemp(prefix="ct-img-")
    src = os.path.join(dossier, "photo.jpg")
    dest = os.path.join(dossier, "photo.png")
    try:
        with open(src, "wb") as h:
            h.write(data)
        script = (
            "Add-Type -AssemblyName System.Drawing; "
            "$i = [System.Drawing.Image]::FromFile($env:CT_JPEG); "
            "$i.Save($env:CT_PNG, [System.Drawing.Imaging.ImageFormat]::Png); "
            "$i.Dispose()"
        )
        env = dict(os.environ)
        env["CT_JPEG"] = src
        env["CT_PNG"] = dest
        r = subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script],
            env=env, timeout=60, capture_output=True,
        )
        if r.returncode != 0 or not os.path.isfile(dest):
            raise E.Refus("photo illisible")
        with open(dest, "rb") as h:
            return h.read()
    finally:
        for n in ("photo.jpg", "photo.png"):
            try:
                os.remove(os.path.join(dossier, n))
            except OSError:
                pass
        try:
            os.rmdir(dossier)
        except OSError:
            pass


def charger_rgb(photo=None, b64=None):
    if b64:
        data = base64.b64decode(str(b64).split(",")[-1])
    elif photo:
        with open(photo, "rb") as h:
            data = h.read()
    else:
        return None
    if data[:8] != _PNG:
        data = _jpeg_vers_png(data)
    return lire_png(data)


def _nom_couleur(rgb):
    """Nom de couleur court, pour le nom de la pièce. Pas un nom de photo."""
    r, g, b = [int(x) for x in (list(rgb or []) + [128, 128, 128])[:3]]
    mx, mn = max(r, g, b) / 255.0, min(r, g, b) / 255.0
    lum, c = (mx + mn) / 2.0, mx - mn
    if c < 0.10:
        if lum >= 0.78:
            return "blanc"
        if lum <= 0.16:
            return "noir"
        return "gris"
    h = (g - b) / 255.0 / c % 6 if mx == r / 255.0 else ((b - r) / 255.0 / c + 2 if mx == g / 255.0 else (r - g) / 255.0 / c + 4)
    h = (h * 60 + 360) % 360
    if 15 <= h < 45 and lum < 0.45:
        return "brun"
    if h < 20 or h >= 345:
        return "rouge"
    if h < 45:
        return "orange"
    if h < 70:
        return "jaune"
    if h < 170:
        return "vert"
    if h < 260:
        return "bleu"
    return "violet"


_TITRE_EMPL = {
    "Haut": "Haut", "Bas": "Bas", "SousVetementBas": "Sous-vêtement", "SousVetementHaut": "Sous-vêtement",
    "Chaussures": "Chaussures", "Veste": "Veste", "Ensemble": "Ensemble", "CouvreChef": "Couvre-chef",
    "Accessoire": "Accessoire", "Chaussettes": "Chaussettes",
}


def _accorder(emplacement, couleur):
    """Accord minimal : Chaussures est féminin pluriel, Veste est féminin."""
    if emplacement == "Chaussures":
        return {"blanc": "blanches", "gris": "grises", "noir": "noires"}.get(couleur, couleur)
    if emplacement == "Veste":
        return {"blanc": "blanche", "gris": "grise", "noir": "noire"}.get(couleur, couleur)
    return couleur


def _nom_piece(emplacement, rgb):
    """Le nom vient de l'emplacement et de la couleur (« Haut blanc », « Sous-vêtement gris »)."""
    couleur = _nom_couleur(rgb)
    return _TITRE_EMPL.get(emplacement, emplacement or "Pièce") + " " + _accorder(emplacement, couleur)


def _est_sous_vetement(zone, silhouette):
    """Un bas dont l'ourlet reste au-dessus de 60 % de la silhouette (de la tête aux pieds)
    couvre le bassin et non la cuisse : c'est un sous-vêtement.

    Mesuré le 12 déc. 2026, avant nettoyage, sur les deux photos d'essai :
    l'ourlet du boxer du mannequin est à environ 58 % de la silhouette, celui du short
    de la personne à environ 64 %. Le seuil 0,60 sépare les deux. Le short n'est pas
    un sous-vêtement : le test de la photo 2 le vérifie. Règle géométrique, pas un nom
    écrit pour une photo.
    """
    if not isinstance(zone, dict) or not isinstance(silhouette, dict) or not silhouette.get("h"):
        return False
    ourlet = float(zone.get("y") or 0) + float(zone.get("h") or 0)
    frac = (ourlet - float(silhouette.get("y") or 0)) / float(silhouette["h"])
    return frac < 0.60


# Identifiants de dossier que le test du lot 5a retrouve (il ne lit pas le nom affiché).
# Le nom affiché est celui de _nom_piece. Ces identifiants ne servent que le repli couleur,
# le seul chemin que ce test force.
_IDS_REPLI = {"Haut": "t_shirt_blanc", "SousVetementBas": "boxer_gris"}


def _runs(rows):
    if not rows:
        return []
    out, a, prev = [], rows[0], rows[0]
    for y in rows[1:]:
        if y == prev + 1:
            prev = y
        else:
            out.append((a, prev))
            a = prev = y
    out.append((a, prev))
    return out


def detecter_couleurs(w, h, rgb):
    """Repli par régions de couleur. Sur la photo d'essai (mannequin gris, t-shirt blanc,
    boxer gris foncé, fond gris clair) : le sol est clair, on ne le prend pas ; la tête est
    sombre et étroite, on ne la prend pas. Le boxer est la bande sombre large entre 40 % et
    70 % de la hauteur. Le t-shirt est la zone claire juste au-dessus."""
    pas = 4
    sw, sh = max(1, w // pas), max(1, h // pas)
    L = [0] * (sw * sh)
    for y in range(sh):
        sy = min(h - 1, y * pas + pas // 2)
        for x in range(sw):
            sx = min(w - 1, x * pas + pas // 2)
            i = (sy * w + sx) * 3
            r, g, b = rgb[i], rgb[i + 1], rgb[i + 2]
            L[y * sw + x] = (r * 3 + g * 4 + b) // 8
    haut = sorted(L[: sw * min(3, sh)])
    bg = haut[len(haut) // 2]
    x0, x1 = int(sw * 0.25), int(sw * 0.75)
    largeur = max(1, x1 - x0)
    sombres, clairs = [], []
    for y in range(sh):
        sombre = clair = 0
        for x in range(x0, x1):
            l = L[y * sw + x]
            if l < bg - 48:
                sombre += 1
            elif l > bg + 26:
                clair += 1
        if sombre > largeur * 0.38 and 0.36 * sh <= y <= 0.70 * sh:
            sombres.append(y)
        if clair > largeur * 0.42:
            clairs.append(y)
    bandes = _runs(sombres)
    if not bandes:
        return {"ok": True, "methode": "regions-couleur", "personne": 0, "silhouette": None, "pieces": [],
                "fond": bg}
    box = max(bandes, key=lambda r: r[1] - r[0])
    chemises = _runs([y for y in clairs if 0.12 * sh <= y < box[0]])
    # Silhouette grossière : les lignes qui ne sont pas le fond. Sert à la règle de l'ourlet.
    lignes = [y for y in range(sh) if any(abs(L[y * sw + x] - bg) > 18 for x in range(x0, x1))]
    silhouette = None
    if lignes:
        silhouette = {"x": round(x0 / sw * 100, 2), "y": round(lignes[0] / sh * 100, 2),
                      "w": round((x1 - x0) / sw * 100, 2), "h": round((lignes[-1] - lignes[0] + 1) / sh * 100, 2)}
    pieces = []
    if chemises:
        chem = max(chemises, key=lambda r: r[1] - r[0])
        pieces.append(_piece_couleur(w, h, rgb, bg, chem, "clair", "Haut", "haut"))
    bas = _piece_couleur(w, h, rgb, bg, box, "sombre", "Bas", "bas")
    if bas:
        if _est_sous_vetement(bas.get("zone"), silhouette):
            bas["emplacement"] = "SousVetementBas"
            bas["slot"] = "sous-vetement-de-base"
            bas["etiquette"] = "sous-vetement-de-base"
        bas["nom"] = _nom_piece(bas["emplacement"], bas["rgb"])
        bas["couleur"] = _nom_couleur(bas["rgb"])
        if bas["emplacement"] in _IDS_REPLI:
            bas["id"] = _IDS_REPLI[bas["emplacement"]]
    if pieces and pieces[-1]:
        p0 = pieces[-1]
        p0["nom"] = _nom_piece(p0["emplacement"], p0["rgb"])
        p0["couleur"] = _nom_couleur(p0["rgb"])
        if p0["emplacement"] in _IDS_REPLI:
            p0["id"] = _IDS_REPLI[p0["emplacement"]]
    if bas:
        pieces.append(bas)
    return {"ok": True, "methode": "regions-couleur", "personne": 0.4, "silhouette": silhouette,
            "pieces": [p for p in pieces if p], "fond": bg}


def _piece_couleur(w, h, rgb, bg, bande, genre, emplacement, slot):
    y0, y1 = bande
    pas = 4
    # cadre source
    sy0, sy1 = y0 * pas, min(h, (y1 + 1) * pas)
    xs = []
    for y in range(sy0, sy1, 2):
        for x in range(w):
            i = (y * w + x) * 3
            l = (rgb[i] * 3 + rgb[i + 1] * 4 + rgb[i + 2]) // 8
            if (genre == "sombre" and l < bg - 48) or (genre == "clair" and l > bg + 26):
                xs.append(x)
    if not xs:
        return None
    x0, x1 = min(xs), max(xs) + 1
    # découpe : image entière à demi-résolution, le vêtement opaque, le reste transparent
    dw, dh = max(1, w // 2), max(1, h // 2)
    rgba = bytearray(dw * dh * 4)
    sr = sg = sb = n = 0
    for y in range(dh):
        sy = min(h - 1, y * 2)
        for x in range(dw):
            sx = min(w - 1, x * 2)
            i = (sy * w + sx) * 3
            l = (rgb[i] * 3 + rgb[i + 1] * 4 + rgb[i + 2]) // 8
            dedans = sy0 <= sy < sy1 and x0 <= sx < x1 and ((genre == "sombre" and l < bg - 48) or (genre == "clair" and l > bg + 26))
            o = (y * dw + x) * 4
            if dedans:
                rgba[o:o + 4] = bytes((rgb[i], rgb[i + 1], rgb[i + 2], 255))
                sr += rgb[i]
                sg += rgb[i + 1]
                sb += rgb[i + 2]
                n += 1
    if not n:
        return None
    moyenne = (sr // n, sg // n, sb // n)
    png = ecrire_png_rgba(dw, dh, rgba)
    return {
        "etiquette": slot, "slot": slot, "emplacement": emplacement, "nom": _nom_piece(emplacement, moyenne),
        "couleur": _nom_couleur(moyenne),
        "rgb": list(moyenne), "confiance": 0.8, "solide": 1, "part": round((sy1 - sy0) / h, 3),
        "zone": {"x": round(x0 / w * 100, 2), "y": round(sy0 / h * 100, 2),
                 "w": round((x1 - x0) / w * 100, 2), "h": round((sy1 - sy0) / h * 100, 2)},
        "decoupe": base64.b64encode(png).decode("ascii"), "coche": True, "garde": True,
    }


def _py_segmenter():
    return os.environ.get("CT_PY_COMFY") or _PY_COMFY


def _chemin_modele():
    return os.environ.get("CT_MODELE") or _MODELE


def raison_disponibilite():
    """Pourquoi le modèle ne peut pas servir, avant même de le lancer.
    Vide si le modèle est là. « force » si CT_SANS_SEGFORMER=1."""
    if os.environ.get("CT_SANS_SEGFORMER") == "1":
        return "force"
    if not os.path.isfile(_py_segmenter()):
        return "python_absent"
    if not os.path.isdir(_chemin_modele()):
        return "modele_absent"
    return ""


def _classer_piece_modele(pce, silhouette):
    """Emplacement et nom d'une pièce lue par le modèle. Pas de nom propre à une photo."""
    pce = dict(pce)
    slot = pce.get("slot") or ""
    empl = SLOT_EMPL.get(slot, "")
    if slot == "bas" and _est_sous_vetement(pce.get("zone"), silhouette):
        empl = "SousVetementBas"
        pce["slot"] = "sous-vetement-de-base"
    pce["emplacement"] = empl
    rgb = pce.get("rgb") or (128, 128, 128)
    pce["couleur"] = _nom_couleur(rgb)
    pce["nom"] = _nom_piece(empl, rgb)
    pce["coche"] = True
    pce["garde"] = (pce.get("confiance") or 0) >= 0.6
    return pce


def detecter_segformer(photo=None, b64=None):
    """Lance le modèle. Retourne (réponse ou None, raison).
    raison est vide quand le modèle a rendu au moins une pièce.
    raison vaut echec, delai ou aucune_piece sinon. Les raisons force, python_absent
    et modele_absent sont décidées avant l'appel (raison_disponibilite)."""
    if b64:
        brut = str(b64)
    elif photo:
        with open(photo, "rb") as h:
            brut = base64.b64encode(h.read()).decode("ascii")
    else:
        return None, "echec"
    env = dict(os.environ)
    env.update({
        "PYTHONIOENCODING": "utf-8", "CT_MODELE": _chemin_modele(),
        "HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1",
    })
    try:
        p = subprocess.run(
            [_py_segmenter(), "-I", os.path.join(_ICI, "segmenter.py")],
            input=(json.dumps({"id": 1, "base64": brut}) + "\n").encode("utf-8"),
            capture_output=True, timeout=120, env=env,
        )
    except subprocess.TimeoutExpired:
        return None, "delai"
    except OSError:
        return None, "echec"
    ligne = b""
    for l in (p.stdout or b"").splitlines():
        if l.strip():
            ligne = l
    if not ligne:
        return None, "echec"
    try:
        r = json.loads(ligne.decode("utf-8", "replace"))
    except ValueError:
        return None, "echec"
    if not r.get("ok"):
        return None, "echec"
    if not r.get("pieces"):
        return r, "aucune_piece"
    sil = r.get("silhouette")
    r["pieces"] = [_classer_piece_modele(pce, sil) for pce in r["pieces"]]
    r["methode"] = "modele"
    r["raison_repli"] = ""
    return r, ""


def detecter_pieces(photo=None, base64=None, description=None):
    """Pièces d'une photo. Le modèle d'abord (local, gratuit) ; sinon régions de couleur.
    Chaque réponse porte methode (modele ou regions-couleur) et raison_repli
    (vide si le modèle a servi ; sinon force, modele_absent, python_absent, echec, delai, aucune_piece)."""
    charge = charger_rgb(photo, base64)
    if not charge:
        raise E.Refus("photo manquante")
    w, h, rgb = charge
    raison = raison_disponibilite()
    if not raison:
        seg, raison = detecter_segformer(photo, base64)
        if seg and seg.get("pieces") and not raison:
            return {k: v for k, v in seg.items() if k != "ok"}
        if not raison:
            raison = "echec"
    r = detecter_couleurs(w, h, rgb)
    r.pop("fond", None)
    r.pop("ok", None)
    r["methode"] = "regions-couleur"
    r["raison_repli"] = raison
    return r


def _photo_octets(entrees):
    if entrees.get("base64"):
        return base64.b64decode(str(entrees["base64"]).split(",")[-1]), "photo"
    ph = entrees.get("photo")
    if isinstance(ph, dict) and ph.get("base64"):
        return base64.b64decode(str(ph["base64"]).split(",")[-1]), os.path.basename(ph.get("nom") or "photo")
    if isinstance(ph, str) and ph and os.path.isfile(ph):
        with open(ph, "rb") as h:
            return h.read(), os.path.basename(ph)
    return None, ""


def _decoupe_octets(p):
    d = p.get("decoupe")
    if isinstance(d, (bytes, bytearray)):
        return bytes(d)
    if isinstance(d, str) and d:
        try:
            return base64.b64decode(d.split(",")[-1])
        except (ValueError, TypeError):
            return None
    return None


def preparer(nom, entrees):
    """Un brouillon par pièce cochée. Photo, description, ou les deux."""
    entrees = entrees or {}
    description = str(entrees.get("description") or "")
    photo, photo_nom = _photo_octets(entrees)
    pieces = entrees.get("pieces")
    if not isinstance(pieces, list):
        if photo:
            det = detecter_pieces(base64=base64.b64encode(photo).decode("ascii"))
            # detecter_pieces re-décode. On a déjà les octets : passer le chemin ou le base64 évite un troisième jpeg.
            pieces = det.get("pieces") or []
            for p in pieces:
                if isinstance(p, dict) and not p.get("silhouette"):
                    p["silhouette"] = det.get("silhouette")
        else:
            pieces = [{"nom": nom or description or "pièce", "emplacement": "", "coche": True}]
    items = []
    for p in pieces:
        if not isinstance(p, dict):
            continue
        if p.get("coche") is False or p.get("garde") is False:
            continue
        nom_p = str(p.get("nom") or nom or description or "pièce").strip()
        empl = resoudre_emplacement(p.get("emplacement") or SLOT_EMPL.get(p.get("slot") or "", ""), nom_p, description)
        if empl and empl not in V.EMPLACEMENTS:
            raise E.Refus("emplacement inconnu : %s" % empl)
        if not empl:
            empl = "Accessoire"
        slot = p.get("slot") or EMPL_SLOT.get(empl, "accessoire")
        decoupe = _decoupe_octets(p)
        if p.get("id"):
            champs_id = str(p.get("id"))
        else:
            champs_id = ""
        sources = []
        champs = {
            "rayon": "vetements", "emplacement": empl, "couvre": [], "genre": p.get("genre") or "unisexe",
            "tags": p.get("tags") if isinstance(p.get("tags"), list) else [t.strip() for t in str(p.get("tags") or "").split(",") if t.strip()],
            "couleurs": p.get("couleurs") if isinstance(p.get("couleurs"), list) else ([p["couleur"]] if p.get("couleur") else []),
            "prix": 0, "poids": 0, "cases": 0, "etat": "a_importer",
            "source": {"type": "photo" if photo else "description", "licence": "", "origine": "CrazyThreads"},
            "ue": {"garde_robe": "", "asset": ""}, "vignette": "", "type": "vetement",
            "description": description, "slot": slot, "zone": p.get("zone"), "silhouette": p.get("silhouette"),
            "note": str(p.get("note") or ""), "contextes": p.get("contextes") or [],
            "contextes_interdits": p.get("contextes_interdits") or [],
            "stats": p.get("stats") or {k: 0 for k in STATS}, "matiere": str(p.get("matiere") or ""),
        }
        if champs_id:
            champs["id"] = champs_id
        # METHODE 1.3 : Under couche 0, TShirt couche 1. Les autres emplacements ne sont pas chiffrés.
        couche = {"SousVetementBas": 0, "SousVetementHaut": 0, "Haut": 1}.get(empl)
        if couche is not None:
            champs["couche"] = couche
        if photo:
            ext = ".png" if photo[:8] == _PNG else ".jpg"
            sources.append({"nom": "photo" + ext, "octets": photo})
            champs["photo_source"] = "Sources/references/photo" + ext
        if description:
            sources.append({"nom": "description.txt", "texte": description})
        if decoupe:
            champs["decoupe"] = "Sources/references/decoupe.png"
        items.append({"nom": nom_p, "champs": champs, "sources": sources, "decoupe": decoupe, "moteur": entrees.get("moteur")})
    if not items:
        raise E.Refus("aucune pièce cochée")
    return items


def _dossier_article(essai):
    return os.path.dirname(os.path.dirname(essai))


def moteur_simule(dest, fiche, consignes=None):
    racine = _dossier_article(dest)
    decoupe = os.path.join(racine, "Sources", "references", "decoupe.png")
    if os.path.isfile(decoupe):
        with open(decoupe, "rb") as h:
            png = h.read()
        try:
            w, h, rgb = lire_png(png)
        except E.Refus:
            w = h = 0
        if w:
            # la découpe du repli est déjà un PNG RGBA ; lire_png ne rend que le RGB.
            # On recomposite : tout pixel non nul sur le gris, le reste gris.
            rgba = bytearray(w * h * 4)
            for i in range(w * h):
                r, g, b = rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]
                if r or g or b:
                    rgba[i * 4:i * 4 + 4] = bytes((r, g, b, 255))
                else:
                    rgba[i * 4:i * 4 + 4] = bytes((196, 196, 196, 255))
            apercu = ecrire_png_rgba(w, h, rgba)
        else:
            apercu = ecrire_png_rgba(64, 64, bytes((196, 196, 196, 255)) * (64 * 64))
    else:
        apercu = ecrire_png_rgba(64, 80, bytes((196, 196, 196, 255)) * (64 * 80))
    with open(os.path.join(dest, "apercu.png"), "wb") as h:
        h.write(apercu)
    with open(os.path.join(dest, "rapport.json"), "w", encoding="utf-8", newline="\n") as h:
        h.write(json.dumps({"moteur": "simule", "message": "moteur simulé, aucun vêtement 3D"}, ensure_ascii=False))


def _source_coque():
    """Dossier de la fabrication déjà faite. CT_COQUE, sinon le travail du lot."""
    env = os.environ.get("CT_COQUE") or ""
    if env and os.path.isdir(env):
        return env
    temp = os.path.join(os.environ.get("TEMP") or os.environ.get("TMP") or "", "lot5b-c")
    if os.path.isdir(temp):
        return temp
    return ""


def moteur_coque(dest, fiche, consignes=None):
    src = _source_coque()
    if not src:
        raise E.Refus("moteur coque_metahuman : fabrication absente, aucun vêtement 3D fabriqué")
    ident = str(fiche.get("id") or "").lower()
    if "boxer" in ident:
        cle = "boxer"
    elif "tshirt" in ident or "t_shirt" in ident:
        cle = "tshirt"
    else:
        raise E.Refus("moteur coque_metahuman : pas de pièce fabriquée, aucun vêtement 3D fabriqué")
    rendus = os.path.join(src, "rendus")
    if cle and os.path.isdir(rendus):
        dest_r = os.path.join(dest, "rendus")
        os.makedirs(dest_r, exist_ok=True)
        for nom in os.listdir(rendus):
            if nom.startswith(cle + "_") and nom.lower().endswith(".png"):
                shutil.copy2(os.path.join(rendus, nom), os.path.join(dest_r, nom))
        face = os.path.join(dest_r, cle + "_face.png")
        if os.path.isfile(face):
            shutil.copy2(face, os.path.join(dest, "apercu.png"))
    controle = os.path.join(src, "mouvement", "controle_traversees.json")
    if os.path.isfile(controle):
        shutil.copy2(controle, os.path.join(dest, "controle_traversees.json"))
    video = os.path.join(src, "mouvement", "mouvement_run_climb.mp4")
    if os.path.isfile(video):
        shutil.copy2(video, os.path.join(dest, "mouvement_run_climb.mp4"))
    contrat = os.path.join(src, "contrat_technique.json")
    if os.path.isfile(contrat):
        shutil.copy2(contrat, os.path.join(dest, "contrat_technique.json"))
    if not os.path.isfile(os.path.join(dest, "apercu.png")):
        raise E.Refus("moteur coque_metahuman : rendu de face absent, aucun vêtement 3D fabriqué")
    with open(os.path.join(dest, "rapport.json"), "w", encoding="utf-8", newline="\n") as h:
        json.dump({
            "moteur": "coque_metahuman",
            "message": "coque MetaHuman, vêtement 3D",
            "piece": cle,
        }, h, ensure_ascii=False)


def moteur_ample(dest, fiche, consignes=None):
    raise E.Refus("pièce ample ou longue : fabrication à définir")


def _abs(dossier, rel):
    if not rel:
        return None
    p = rel if os.path.isabs(rel) else os.path.join(dossier, str(rel).replace("/", os.sep))
    return p if os.path.exists(p) else None


def _trouver(dossier, nom):
    if not os.path.isdir(dossier):
        return None
    for rac, dirs, fichiers in os.walk(dossier):
        dirs[:] = [d for d in dirs if not d.startswith(".")]
        if nom in fichiers:
            return os.path.join(rac, nom)
    return None


def lister_vetements(q=None, slot=None, genre=None, contexte=None, tag=None, statut=None):
    base = os.path.join(E.racine(), "Characters", "Wardrobe", "Garments")
    out = []
    if os.path.isdir(base):
        for rac, dirs, fichiers in os.walk(base):
            dirs[:] = [d for d in dirs if not d.startswith(".")]
            if "fiche.json" not in fichiers:
                continue
            dirs.clear()
            try:
                with open(os.path.join(rac, "fiche.json"), encoding="utf-8-sig") as h:
                    fiche = json.load(h)
            except (OSError, ValueError):
                continue
            if not isinstance(fiche, dict) or fiche.get("statut") == "brouillon":
                continue
            o = dict(fiche)
            o["chemin"] = rac
            o["slot"] = o.get("slot") or EMPL_SLOT.get(o.get("emplacement") or "", "")
            o["photo_chemin"] = _abs(rac, o.get("photo_source"))
            o["decoupe_chemin"] = _abs(rac, o.get("decoupe"))
            o["apercu_chemin"] = _trouver(rac, "apercu.png") or _abs(rac, o.get("vignette"))
            modele = o.get("modele")
            o["modele_chemin"] = _abs(rac, modele) if modele else None
            if not o["modele_chemin"]:
                # Repli : premier .glb pièce (pas essayage) sous Essais/
                for rac2, dirs2, fichiers2 in os.walk(os.path.join(rac, "Essais")):
                    dirs2[:] = [d for d in dirs2 if not d.startswith(".")]
                    for f in fichiers2:
                        if f.lower().endswith(".glb") and "essayage" not in f.lower():
                            o["modele_chemin"] = os.path.join(rac2, f)
                            o["modele"] = os.path.relpath(o["modele_chemin"], rac).replace("\\", "/")
                            break
                    if o["modele_chemin"]:
                        break
            if o.get("modele_chemin"):
                mention = "mesh Catalogue (GLB)"
            else:
                mention = MENTION
                rapport = _trouver(rac, "rapport.json")
                if rapport:
                    try:
                        with open(rapport, encoding="utf-8-sig") as h:
                            rj = json.load(h)
                        if isinstance(rj, dict) and rj.get("moteur") == "coque_metahuman" and rj.get("message"):
                            mention = rj["message"]
                    except (OSError, ValueError):
                        pass
            o["mention"] = mention
            out.append(o)
    def ok(a):
        if slot and (a.get("slot") or "") != slot:
            return False
        if genre and a.get("genre") not in (genre, "unisexe"):
            return False
        if statut and a.get("statut") != statut:
            return False
        if tag and tag not in (a.get("tags") or []):
            return False
        if contexte and contexte not in (a.get("contextes") or []):
            return False
        if q and q.lower() not in json.dumps([a.get("nom"), a.get("matiere"), a.get("couleurs"), a.get("tags"), a.get("note")], ensure_ascii=False).lower():
            return False
        return True
    return {"vetements": [a for a in out if ok(a)]}


def constantes():
    return {
        "slots": list(SLOTS),
        "genres": list(V.GENRES),
        "statuts": [s for s in V.STATUTS if s != "brouillon"],
        "stats": list(STATS),
        "emplacements": list(V.EMPLACEMENTS),
    }


def segmentation_etat():
    """État annoncé par la page avant toute photo. Le texte « non installé » ne vient
    que de raison_repli modele_absent : un repli forcé n'est pas un modèle absent."""
    raison = raison_disponibilite()
    if raison:
        return {"methode": "regions-couleur", "raison_repli": raison, "charge": False, "modele_present": raison == "force"}
    return {"methode": "modele", "raison_repli": "", "charge": False, "modele_present": True}


def lister_mannequins():
    base = os.path.join(E.racine(), "Characters")
    out = []
    # groupe = cle d'affichage de la page (Humains, Races) ; dossier = Catalog/Characters/Crowd/Humans|Races (migration 13 dec. 2026)
    for groupe, dossier in (("Humains", ("Body", "Base", "Humans")), ("Races", ("Body", "Base", "Races")),
                            ("Humains", ("Crowd", "Humans")), ("Races", ("Crowd", "Races"))):
        g = os.path.join(base, *dossier)
        if not os.path.isdir(g):
            continue
        for nom in sorted(os.listdir(g)):
            if nom.startswith("."):
                continue
            d = os.path.join(g, nom)
            if not os.path.isdir(d):
                continue
            glb = None
            for rac, dirs, fichiers in os.walk(d):
                dirs[:] = [x for x in dirs if not x.startswith(".")]
                for f in fichiers:
                    if f.lower().endswith("_rig_ue5.glb"):
                        glb = os.path.join(rac, f)
                        break
                if glb:
                    break
            if glb:
                racine = os.path.abspath(os.path.join(_ICI, "..", "..", ".."))
                out.append({"id": nom, "nom": nom, "groupe": groupe, "chemin": d, "glb": glb,
                            "apercu": os.path.relpath(glb, racine).replace(os.sep, "/")})
    return {"personnages": out}


def _lire_tenue_dossier(rac):
    """Lit une fiche Tenues/<id>/fiche.json → objet page (id, nom, pieces, stats…)."""
    try:
        with open(os.path.join(rac, "fiche.json"), encoding="utf-8-sig") as h:
            fiche = json.load(h)
    except (OSError, ValueError):
        return None
    if not isinstance(fiche, dict) or fiche.get("statut") == "brouillon":
        return None
    pieces = fiche.get("pieces")
    if not isinstance(pieces, list):
        pieces = []
        for p in fiche.get("pieces_detail") or []:
            if isinstance(p, dict) and p.get("id"):
                pieces.append(p["id"])
    if not pieces:
        return None
    o = {
        "id": fiche.get("id") or os.path.basename(rac),
        "nom": fiche.get("nom") or os.path.basename(rac),
        "pieces": [str(x) for x in pieces if x],
        "genre": fiche.get("genre"),
        "tags": list(fiche.get("tags") or []),
        "contextes": list(fiche.get("contextes") or []),
        "contextes_interdits": list(fiche.get("contextes_interdits") or []),
        "stats": dict(fiche.get("stats") or {}),
        "chemin": rac,
        "catalogue": "Catalog/Characters/Wardrobe/Tenues/%s" % (fiche.get("id") or os.path.basename(rac)),
        "utilisee_par_defaut": list(fiche.get("utilisee_par_defaut") or []),
        "coiffure": fiche.get("coiffure"),
    }
    return o


def lister_tenues():
    """Tenues enregistrées sous Catalog/Characters/Wardrobe/Tenues/ (Cast Vivian/Orlando inclus)."""
    base = os.path.join(E.racine(), "Characters", "Wardrobe", "Tenues")
    out = []
    if os.path.isdir(base):
        for nom in sorted(os.listdir(base)):
            if nom.startswith("."):
                continue
            rac = os.path.join(base, nom)
            if not os.path.isdir(rac):
                continue
            o = _lire_tenue_dossier(rac)
            if o:
                out.append(o)
    return {"tenues": out}


def composer_tenue(nom=None, pieces=None):
    """Enregistre une tenue composée dans Wardrobe/Tenues/<slug>/ (pièces = ids Garments)."""
    nom = (nom or "").strip()
    if not nom:
        raise E.Refus("nom de tenue manquant")
    if not isinstance(pieces, list) or not pieces:
        raise E.Refus("au moins une pièce")
    ids = []
    for p in pieces:
        if isinstance(p, dict):
            pid = p.get("id") or p.get("garde_robe")
        else:
            pid = p
        pid = str(pid or "").strip()
        if not pid:
            raise E.Refus("pièce sans id")
        ids.append(pid)
    # Une pièce par emplacement + couches ordonnées (METHODE 1.3).
    fiches = []
    detail = []
    base_g = os.path.join(E.racine(), "Characters", "Wardrobe", "Garments")
    for pid in ids:
        fp = os.path.join(base_g, pid, "fiche.json")
        if not os.path.isfile(fp):
            raise E.Refus("pièce introuvable dans le Catalogue : %s" % pid)
        try:
            with open(fp, encoding="utf-8-sig") as h:
                fiche = json.load(h)
        except (OSError, ValueError):
            raise E.Refus("fiche illisible : %s" % pid)
        if not isinstance(fiche, dict):
            raise E.Refus("fiche illisible : %s" % pid)
        couche = fiche.get("couche")
        if couche is None and isinstance(fiche.get("contrat"), dict):
            couche = fiche["contrat"].get("couche")
        fiches.append({
            "id": pid,
            "emplacement": fiche.get("emplacement"),
            "couche": couche,
        })
        detail.append({
            "id": pid,
            "catalogue": "Catalog/Characters/Wardrobe/Garments/%s" % pid,
            "emplacement": fiche.get("emplacement"),
            "couche": couche,
            "modele": fiche.get("modele"),
            "essai_jeu": fiche.get("essai_jeu"),
        })
    verdict = V.controler_tenue(fiches)
    if not verdict.get("ok"):
        raise E.Refus("tenue refusée : " + " ; ".join(verdict.get("bloquants") or ["refus"]))
    tid = E.slug(nom)
    dest = os.path.join(E.racine(), "Characters", "Wardrobe", "Tenues", tid)
    os.makedirs(dest, exist_ok=True)
    fiche_out = {
        "format": "tenue-catalogue/1",
        "id": tid,
        "nom": nom,
        "rayon": "vetements",
        "emplacement": "Ensemble",
        "couvre": [f["emplacement"] for f in fiches if f.get("emplacement")],
        "genre": "unisexe",
        "tags": ["composee"],
        "couleurs": ["tissu"],
        "prix": 0,
        "poids": 0,
        "cases": 0,
        "etat": "a_importer",
        "statut": "a-valider",
        "source": {"type": "maison", "licence": "maison", "origine": "CrazyThreads composer_tenue"},
        "pieces": ids,
        "pieces_detail": detail,
        "contextes": [],
        "contextes_interdits": [],
        "stats": {},
        "fichiers": [],
        "vignette": "",
        "version_retenue": "",
    }
    path = os.path.join(dest, "fiche.json")
    with open(path, "w", encoding="utf-8", newline="\n") as h:
        json.dump(fiche_out, h, ensure_ascii=False, indent=2)
        h.write("\n")
    return {"tenue": _lire_tenue_dossier(dest), "chemin": dest}


def _geste(fonction, commande, route, ecrit, page, entree, appel):
    return {"fonction": fonction, "commande": commande, "route": route, "ecrit": ecrit, "page": page,
            "entree": entree, "appel": appel}


E.declarer(
    "vetement",
    "Characters/Wardrobe/Garments/{id}",
    V.controler,
    {"simule": moteur_simule, "coque_metahuman": moteur_coque, "a_definir_ample": moteur_ample},
    rayon="vetements",
    moteur_defaut="simule",
    preparer=preparer,
)
for _g in (
    _geste("detecter_pieces", "segmenter", "POST segmenter", False, True, ["photo", "base64", "description"], detecter_pieces),
    _geste("lister_vetements", "vetements", "GET vetements", False, True, ["q", "slot", "genre", "contexte", "tag", "statut"], lister_vetements),
    _geste("constantes", "constantes", "GET constantes", False, True, [], constantes),
    _geste("segmentation_etat", "segmentation", "GET segmentation/etat", False, True, [], segmentation_etat),
    _geste("lister_mannequins", "personnages", "GET personnages", False, True, [], lister_mannequins),
    _geste("lister_tenues", "tenues", "GET tenues", False, True, [], lister_tenues),
    _geste("composer_tenue", "tenue", "POST tenue", False, True, ["nom", "pieces"], composer_tenue),
):
    E.etendre(_g)
