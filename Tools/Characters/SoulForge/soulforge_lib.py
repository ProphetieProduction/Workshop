# -*- coding: utf-8 -*-
"""soulforge_lib.py : SoulForge est le gabarit (lot 4, brief BRIEF-LOT4-GABARIT.md, décision de Steve du 12 déc. 2026).

La seule implémentation de chaque geste sur un personnage : créer, dire l'état, donner l'étape suivante, lire et
enregistrer la fiche ou les stats, montrer les preuves, valider, retirer son oui, ouvrir le corps dans Unreal, suivre
le corps, décrire la structure. La page du Workshop (par module.js, qui n'est qu'un tuyau) et le bot (par soulforge.py)
appellent ces mêmes fonctions. Bibliothèque standard seulement (Python 3.11 d'Unreal 5.9, ou 3.12).

Qui sait quoi :
- La structure vérifiable (fichiers, dossiers, attributs, champs de fiche) vit ICI. L'ancien juge
  Catalog/Characters/verifier_personnage.py est abandonné : on ne le ressuscite pas.
- Cette bibliothèque est la seule à écrire dans le dossier d'un personnage. Le modèle de départ est fabriqué ici.
- Le jugement artistique (visage, lore) reste humain — Steve / l'œil — pas un script juge.

Réglages (variables d'environnement) :
  SOULFORGE_PERSONNAGES   dossier des personnages (défaut : Catalog/Characters/Cast du dépôt ; Orlando, Vivian : BaseModels/Male, Female)
  VISIONNEUSE_RACINE      racine des chemins d'images rendus (défaut : la racine du dépôt)
  SOULFORGE_TRACE         fichier : une ligne par geste (heure, fonction, origine page ou cli)
  SOULFORGE_SANS_UNREAL   fichier : ouvrir_corps fait tout sauf démarrer powershell et y ajoute une ligne JSON
                          (la commande, le fichier d'arguments et son contenu) ; le « lancement en cours » est noté
                          dans <fichier>.lancement
  SOULFORGE_UNREAL_OUVERT oui | non : remplace la recherche de UnrealEditor.exe par tasklist
  SOULFORGE_ESSAI_UNREAL  JSON passé tel quel dans les arguments (champ essai), pour test-lot3-unreal.js
"""
import contextlib
import datetime
import hashlib
import io
import json
import math
import ntpath
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unicodedata

ICI = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.path.abspath(os.path.join(ICI, "..", "..", ".."))

LANCER = os.path.join(ENGINE, "Tools", "Integrations", "MetaHuman", "Personnages", "lancer.ps1")
PROJET_SF = os.path.join(ENGINE, "Tools", "Integrations", "MetaHuman", "SoulForge", "SoulForge.uproject")
SCRIPT_CORPS = "sf_corps_dossier.py"
SCRIPT_ASSEMBLER = "sf_assembler.py"   # assemblage unique du corps MetaHuman (Blueprint avec BodyMesh et FaceMesh)
DOSSIER_ASSEMBLE = "Assembled"         # sous-dossier Unreal du résultat, à côté du MHC (ex. /GrokCharacters/BaseModels/Male/Assembled)
COMMUN_ASSEMBLE = "/GrokCharacters/Common"  # pièces communes des MetaHumans assemblés, dans le plugin partagé (tout projet qui monte le plugin les trouve)
RAM_MIN_GO = 10                         # règle du studio : 10 Go libres avant d'ouvrir Unreal pour assembler
DELAI_LANCEMENT = 90000  # ms : un double clic pendant qu'Unreal démarre (avant qu'il paraisse dans tasklist) est refusé

# Les huit étapes, dans l'ordre de la page (lot 2). La voix est sautée pour l'instant.
ETAPES = ["fiche", "stats", "references", "corps", "visage", "tenue", "animations", "voix"]
VALIDABLES = [e for e in ETAPES if e != "voix"]
# Dossiers de la racine qui ne sont jamais des personnages : les familles de l'ancienne organisation et les références.
FAMILLES = {"base", "humains", "races", "robots", "animaux", "references diverses"}

# ---- Structure personnage (remplace l'ancien juge verifier_personnage, abandonné) ----
FICHIERS_REQUIS = [
    "fiche.md", "stats.json", "tenue.json", "animations.json", "statut.json",
    "voix/voix.json", "corps/MetaHuman/corps.json", "references/",
]
DOSSIERS_CREES = ["Accueil/", "references/", "corps/Tripo/", "voix/echantillons/", "corps/MetaHuman/"]
SECTIONS = list(ETAPES)
SECTIONS_FICHE = [
    "Identité", "Apparence", "Stats", "Personnalité", "Goûts", "Combat", "Relations",
    "Sexualité", "Valeurs", "Destin", "Voix", "Mouvement", "Place", "Lore", "Notes",
]
ATTRIBUTS = ["Force", "Dextérité", "Endurance", "Intelligence", "Volonté", "Charisme"]
SOFT_CAP = 6
RACES = {"humain": "humain", "eveille": "éveillé"}
EVEILS = {"aucun", "eveille"}
COMPETENCES = []  # listes ouvertes : le Rulebook fait foi, pas un juge
CHAMPS_OBLIGATOIRES = [
    "Nom", "Sexe", "Âge (et année de naissance si elle est connue)", "Origine", "Métier ou occupation",
    "Race (humain par défaut)", "En une phrase", "Description pour un modèle d'image", "Signes distinctifs",
    "Attitude (reprise du classeur)", "Traits principaux", "Orientation",
]
CHAMPS_FACULTATIFS = [
    "Surnoms", "Défauts", "Humour", "Peurs", "Ce qui le met en colère", "Ce qui le touche",
    "Nourriture (ce qu'il aime, ce qu'il refuse)", "Boisson", "Musique", "Style vestimentaire", "Loisirs",
    "Ce qu'il déteste", "Style de combat", "Armes préférées", "Autres habiletés utiles", "Attitude sous pression",
    "Limites (ce qu'il ne fait jamais)", "Famille, amis, alliés", "Rivaux", "Comment il se fait des amis",
    "Ce qu'il attend des autres", "Ce qui l'attire", "Comment il flirte", "Ce qu'il accepte", "Ce qu'il refuse",
    "Comment il exprime son consentement", "Comment il exprime son refus", "Limites strictes",
    "Ce qui compte le plus pour lui", "Ce qu'il ne ferait jamais",
    "Sa ligne grise (ce qu'il ferait seulement dans certaines conditions)", "Rapport à l'argent, au pouvoir, à la loi",
    "Ambitions", "Ce qu'il veut pour son avenir", "Ce qu'il craint pour le futur",
    "Destin futur (évolution possible, reprise du classeur)", "Description de la voix",
    "Démarche", "Posture", "Gestes signatures", "Façon de s'asseoir, d'attendre, de regarder",
    "Rôle possible (joueur, compagnon, PNJ, adversaire)", "Ouverture (reprise du classeur)",
    "Développement / influence du joueur", "Questions ouvertes", "Sources", "Décisions de Steve",
]
CHAMPS_RENVOI = [
    "Visage de face", "Pose en pied", "Corps", "Coiffure par défaut", "Tenue par défaut (qui peut s'enlever)",
    "Voir stats.json (format", "Voix choisie", "Clips choisis", "Place dans le monde", "Histoire",
]
PRENOM_BASE = {"Vivian": "Vivian", "Orlando": "Orlando"}


def sans_accent(s):
    return "".join(c for c in unicodedata.normalize("NFD", str(s or "")) if unicodedata.category(c) != "Mn").lower()


def cle_champ(cle):
    return re.sub(r"\s+", " ", sans_accent(cle).strip(" :"))


class _SectionJuge:
    """Accumulateur léger (ex-V.Section) : présence disque, pas jugement artistique."""

    def __init__(self, nom):
        self.nom = nom
        self.problemes = []
        self.infos = []
        self.presente = False
        self.valide = False


def fichier_plugin(asset_unreal):
    """/GrokCharacters/Foo/Bar -> Catalog/Characters/Unreal/GrokCharacters/Content/Foo/Bar.uasset."""
    p = str(asset_unreal or "").split(".")[0]
    m = re.match(r"^/([A-Za-z0-9_]+)/([A-Za-z0-9_/\-]+)$", p)
    if not m:
        return None
    plug, reste = m.group(1), m.group(2)
    return os.path.join(ENGINE, "Catalog", "Characters", "Unreal", plug, "Content", *reste.split("/")) + ".uasset"


# ======================= La table des gestes =======================
# Une ligne par geste : la fonction (une seule implémentation), la sous-commande de soulforge.py, la route HTTP de
# module.js (sous /m/soulforge/api/), s'il écrit dans un dossier de personnage, et si la page l'utilise.
# entree : les champs de l'objet d'entrée (requête GET, corps JSON du POST, ou arguments de la ligne de commande).
GESTES = [
    {"fonction": "preparer_wannabe", "commande": "preparer", "route": "POST preparer", "ecrit": True, "page": True, "entree": ["prenom"]},
    {"fonction": "lister_personnages", "commande": "liste", "route": "GET personnages", "ecrit": False, "page": True, "entree": []},
    {"fonction": "etat_personnage", "commande": "etat", "route": "GET etat", "ecrit": False, "page": True, "entree": ["prenom"],
     "note": "peut retirer le oui du corps si corps.json est plus récent que lui"},
    {"fonction": "etape_suivante", "commande": "suivante", "route": "GET suivante", "ecrit": False, "page": True, "entree": ["prenom"],
     "note": "nouveau au lot 4 ; alias de commande : etape-suivante"},
    {"fonction": "creer_personnage", "commande": "creer", "route": "POST nouveau", "ecrit": True, "page": True, "entree": ["prenom"]},
    {"fonction": "lire_fiche", "commande": "fiche", "route": "GET fiche", "ecrit": False, "page": True, "entree": ["prenom"]},
    {"fonction": "enregistrer_fiche", "commande": "fiche --ecrire", "route": "POST fiche", "ecrit": True, "page": True, "entree": ["prenom", "version", "texte"]},
    {"fonction": "lire_stats", "commande": "stats", "route": "GET stats", "ecrit": False, "page": True, "entree": ["prenom"]},
    {"fonction": "enregistrer_stats", "commande": "stats --ecrire", "route": "POST stats", "ecrit": True, "page": True, "entree": ["prenom", "version", "donnees"]},
    {"fonction": "preuves", "commande": "preuves", "route": "GET preuves", "ecrit": False, "page": True, "entree": ["prenom", "etape"],
     "note": "l'étape corps peut retirer le oui du corps"},
    {"fonction": "valider", "commande": "valider", "route": "POST valider", "ecrit": True, "page": True, "entree": ["prenom", "etape"]},
    {"fonction": "retirer_oui", "commande": "retirer", "route": "POST retirer", "ecrit": True, "page": True, "entree": ["prenom", "etape"]},
    {"fonction": "ouvrir_corps", "commande": "ouvrir", "route": "POST ouvrir", "ecrit": False, "page": True, "entree": ["prenom"],
     "note": "lance Unreal (lancer.ps1 sans fenêtre) ; n'écrit que le fichier d'arguments, hors du dossier"},
    {"fonction": "suivi_corps", "commande": "suivi", "route": "GET suivi", "ecrit": False, "page": True, "entree": ["prenom"]},
    {"fonction": "assembler_corps", "commande": "assembler", "route": "POST assembler", "ecrit": True, "page": False, "entree": ["prenom"],
     "note": "assemble une fois le corps MetaHuman dans Unreal (lancer.ps1, sf_assembler.py) : Blueprint dans <dossier du MHC>/Assembled, photos en pied dans corps/MetaHuman/assemblage"},
    {"fonction": "structure", "commande": "structure", "route": "GET structure", "ecrit": False, "page": False, "entree": []},
]


class Refus(Exception):
    """Un refus : message en clair, statut HTTP, code (la page le traduit) et valeurs."""

    def __init__(self, message, statut=400, code=None, vars=None):
        super().__init__(message)
        self.message, self.statut, self.code, self.vars = message, statut, code, vars


# ======================= Petits outils =======================

# Les personnages Cast vivent dans Catalog/Characters/Cast/<Prénom>.
# SOULFORGE_PERSONNAGES (essais) : un dossier plat, un personnage par sous-dossier.
CHARACTERS = os.path.join(ENGINE, "Catalog", "Characters")


def dossier_personnages():
    return os.path.abspath(os.environ.get("SOULFORGE_PERSONNAGES") or os.path.join(CHARACTERS, "Cast"))


def _bases():
    """Anciens BaseModels hors Cast : plus utilisés (Vivian/Orlando sont Cast)."""
    return []


def chemin_perso(prenom):
    """Le dossier d'un personnage (sans vérifier qu'il existe)."""
    p = "" if prenom is None else str(prenom)
    return os.path.join(dossier_personnages(), p)


def racine_images():
    return os.path.abspath(os.environ.get("VISIONNEUSE_RACINE") or ENGINE)


def maintenant_ms():
    return time.time() * 1000


def mtime_ms(f):
    try:
        return os.stat(f).st_mtime_ns / 1e6
    except OSError:
        return None


def deux(n):
    return "%02d" % n


def horodatage(d=None):
    d = d or datetime.datetime.now()
    return d.strftime("%Y-%m-%d_%H%M%S")


def date_du_jour(d=None):
    d = d or datetime.datetime.now()
    return d.strftime("%Y-%m-%d")


def js(o):
    """Les nombres comme JSON.stringify : un flottant entier s'écrit sans « .0 »."""
    if isinstance(o, float) and math.isfinite(o) and o == int(o) and abs(o) < 1e21:
        return int(o)
    if isinstance(o, dict):
        return {k: js(v) for k, v in o.items()}
    if isinstance(o, list):
        return [js(v) for v in o]
    return o


def en_json(o, indent=None):
    return json.dumps(js(o), ensure_ascii=False, indent=indent, separators=(",", ": ") if indent else (",", ":"))


def vrai_js(x):
    """La vérité de JavaScript : {} et [] sont vrais, 0, '' et null sont faux."""
    if isinstance(x, (dict, list)):
        return True
    return bool(x)


def lire_brut(f):
    """Le texte tel quel : BOM et fins de ligne gardés (rien n'est traduit), ou None."""
    try:
        with open(f, "rb") as h:
            return h.read().decode("utf-8", errors="replace")
    except OSError:
        return None


def lire_json(f):
    b = lire_brut(f)
    if b is None:
        return None
    try:
        return json.loads(b[1:] if b.startswith("﻿") else b)
    except ValueError:
        return None


def sans_bom(t):
    return t[1:] if t.startswith("﻿") else t


def empreinte(t):
    return hashlib.sha1(t.encode("utf-8", errors="surrogatepass")).hexdigest()[:16]


# Ordre des noms à peu près comme localeCompare('fr') : ponctuation, puis chiffres, puis lettres sans casse ni accent.
_PONCT = "_-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$"


def cle_fr(n):
    k = []
    for c in n:
        if c in _PONCT:
            k.append((0, _PONCT.index(c)))
        elif c.isdigit():
            k.append((1, c))
        elif c.isalpha():
            k.append((2, sans_accent(c)))
        else:
            k.append((3, c))
    return (k, n)


def forme(brut):
    return {"bom": brut.startswith("﻿"), "nl": "\r\n" if "\r\n" in brut else "\n", "finale": brut.endswith("\n")}


def json_avec_forme(o, brut):
    fo = forme(brut if brut is not None else "\n")
    t = json.dumps(js(o), ensure_ascii=False, indent=2)
    return ("﻿" if fo["bom"] else "") + t.replace("\n", fo["nl"]) + (fo["nl"] if fo["finale"] else "")


def copie_datee(f):
    """fiche.md -> fiche.2026-12-12_143005.md (-2, -3... si deux copies tombent dans la même seconde). Rend le nom, ou None."""
    if not os.path.exists(f):
        return None
    base, ext = os.path.splitext(f)
    base = base + "." + horodatage()
    c, n = base + ext, 2
    while os.path.exists(c):
        c, n = base + "-" + str(n) + ext, n + 1
    with open(f, "rb") as src, open(c, "xb") as dst:
        shutil.copyfileobj(src, dst)
    return os.path.basename(c)


def ecrire(f, contenu):
    """Écriture par un fichier temporaire renommé : jamais un fichier à moitié écrit."""
    tmp = "%s.ecriture-%d-%d" % (f, os.getpid(), int(maintenant_ms()))
    with open(tmp, "wb") as h:
        h.write(contenu.encode("utf-8", errors="surrogatepass"))
    try:
        os.replace(tmp, f)
    except OSError:
        with contextlib.suppress(OSError):
            os.remove(tmp)
        raise


def rel_image(f):
    """Chemin relatif à la racine des images (barres /), ou None s'il n'existe pas ou sort de la racine."""
    if not f or not os.path.exists(f):
        return None
    try:
        r = os.path.relpath(f, racine_images())
    except ValueError:
        return None
    if r.startswith("..") or os.path.isabs(r):
        return None
    return r.replace(os.sep, "/")


# ======================= Les personnages =======================

def _est_famille_ou_cache(nom):
    return nom.startswith("_") or nom.startswith(".") or nom.lower() in FAMILLES


def lister_personnages():
    """{ personnages: [{ prenom, visage }], anciens: [{ nom, motif }] }. Rapide : aucun vérificateur lancé.
    anciens : dossiers de l'ancienne organisation (fiche.json sans statut.json ni fiche.md), signalés, jamais ouverts."""
    base = dossier_personnages()
    try:
        ents = sorted(os.scandir(base), key=lambda e: e.name)
    except OSError:
        return {"personnages": [], "anciens": []}
    persos, anciens = [], []
    entrees = []
    for e in ents:
        try:
            if os.environ.get("SOULFORGE_CIBLE") and e.name != os.environ["SOULFORGE_CIBLE"]:
                continue
            if not e.is_dir() or _est_famille_ou_cache(e.name):
                continue
        except OSError:
            continue
        entrees.append((e.name, os.path.join(base, e.name)))
    for nom, d in entrees + _bases():
        if os.path.exists(os.path.join(d, "statut.json")) or os.path.exists(os.path.join(d, "fiche.md")):
            persos.append({"prenom": nom, "visage": visage(nom)})
        elif os.path.exists(os.path.join(d, "fiche.json")):
            anciens.append({"nom": nom, "motif": "fiche.json sans statut.json"})
    persos.sort(key=lambda p: cle_fr(p["prenom"]))
    anciens.sort(key=lambda a: cle_fr(a["nom"]))
    return {"personnages": persos, "anciens": anciens}


def dossier_de(prenom):
    p = "" if prenom is None else str(prenom)
    if not p or re.search(r"[\\/]", p) or _est_famille_ou_cache(p):
        raise Refus("personnage inconnu : " + p, 404)
    d = chemin_perso(p)
    if not os.path.exists(os.path.join(d, "statut.json")) and not os.path.exists(os.path.join(d, "fiche.md")):
        raise Refus("personnage inconnu : " + p, 404)
    return d


def visage(prenom):
    """Photo de face pour /api/visionneuse/fichier, ou None : la page met une silhouette."""
    ref = os.path.join(chemin_perso(prenom), "references")
    for nom in ("visage.png", "visage.jpg", "visage.jpeg", "visage.webp"):
        r = rel_image(os.path.join(ref, nom))
        if r:
            return r
    try:
        for e in sorted(os.scandir(ref), key=lambda x: x.name.lower()):
            if not e.is_file():
                continue
            ext = os.path.splitext(e.name)[1].lower()
            if ext in {".png", ".jpg", ".jpeg", ".webp"} and "face" in e.name.lower():
                return rel_image(e.path)
    except OSError:
        pass
    return None


def _oui_steve(dossier, cle):
    st = lire_json(os.path.join(dossier, "statut.json"))
    s = (st or {}).get("sections", {}).get(cle) if isinstance(st, dict) else None
    return isinstance(s, dict) and s.get("valide") is True


def _section_presence(dossier, cle):
    """Présence disque seule (pas de jugement artistique)."""
    s = {"presente": False, "valide": False, "validee_par_steve": _oui_steve(dossier, cle), "problemes": [], "infos": []}
    if cle == "fiche":
        s["presente"] = os.path.exists(os.path.join(dossier, "fiche.md"))
        if s["presente"]:
            brut = lire_brut(os.path.join(dossier, "fiche.md")) or ""
            s["valide"] = len(sans_bom(brut).strip()) > 80
            if not s["valide"]:
                s["problemes"].append("fiche trop courte")
        else:
            s["problemes"].append("fiche.md absente")
    elif cle == "stats":
        f = os.path.join(dossier, "stats.json")
        s["presente"] = os.path.exists(f)
        if s["presente"]:
            o = lire_json(f)
            attrs = (o or {}).get("attributs") if isinstance(o, dict) else None
            s["valide"] = isinstance(attrs, dict) and all(attrs.get(a) is not None for a in ATTRIBUTS)
            if not s["valide"]:
                s["problemes"].append("attributs incomplets")
        else:
            s["problemes"].append("stats.json absent")
    elif cle == "references":
        ref = os.path.join(dossier, "references")
        imgs = []
        try:
            imgs = [e.name for e in os.scandir(ref) if e.is_file() and os.path.splitext(e.name)[1].lower() in {".png", ".jpg", ".jpeg", ".webp"}]
        except OSError:
            pass
        s["presente"] = bool(imgs)
        s["valide"] = len(imgs) >= 1
        if not s["presente"]:
            s["problemes"].append("aucune image dans references/")
    elif cle == "corps":
        f = os.path.join(dossier, "corps", "MetaHuman", "corps.json")
        s["presente"] = os.path.exists(f)
        if s["presente"]:
            o = lire_json(f)
            s["valide"] = isinstance(o, dict) and bool(o.get("asset_unreal") or o.get("asset"))
            if not s["valide"]:
                s["problemes"].append("corps.json sans asset")
        else:
            s["problemes"].append("corps/MetaHuman/corps.json absent")
    elif cle == "visage":
        ref = os.path.join(dossier, "references")
        a_face = False
        try:
            for e in os.scandir(ref):
                if e.is_file() and os.path.splitext(e.name)[1].lower() in {".png", ".jpg", ".jpeg", ".webp"}:
                    if "face" in e.name.lower() or e.name.lower().startswith("visage"):
                        a_face = True
                        break
        except OSError:
            pass
        t = lire_json(os.path.join(dossier, "tenue.json"))
        coif = (t or {}).get("coiffure") if isinstance(t, dict) else None
        s["presente"] = a_face or os.path.exists(os.path.join(dossier, "tenue.json"))
        s["valide"] = isinstance(coif, dict) and bool(coif.get("nom") or coif.get("catalogue") or coif.get("lien"))
        if not s["valide"]:
            s["problemes"].append("coiffure absente dans tenue.json")
    elif cle == "tenue":
        f = os.path.join(dossier, "tenue.json")
        s["presente"] = os.path.exists(f)
        if s["presente"]:
            o = lire_json(f)
            vets = (o or {}).get("vetements") if isinstance(o, dict) else None
            if not isinstance(vets, list) or not vets:
                s["valide"] = False
                s["problemes"].append("aucun vêtement dans tenue.json")
            else:
                manques = []
                for v in vets:
                    if not isinstance(v, dict):
                        manques.append("entrée tenue illisible")
                        continue
                    cat = (v.get("catalogue") or "").replace("/", os.sep)
                    mesh = (v.get("mesh") or "").replace("/", os.sep)
                    if cat:
                        fiche_p = os.path.join(ENGINE, cat, "fiche.json")
                        if not os.path.isfile(fiche_p):
                            manques.append("catalogue manquant : %s" % (v.get("id") or v.get("catalogue")))
                    if mesh:
                        mesh_p = mesh if os.path.isabs(mesh) else os.path.join(ENGINE, mesh)
                        if not os.path.isfile(mesh_p):
                            manques.append("mesh manquant : %s" % (v.get("id") or mesh))
                    elif not cat:
                        manques.append("pièce sans catalogue ni mesh")
                tenue_cat = (o.get("tenue_catalogue") or "").replace("/", os.sep)
                if tenue_cat:
                    tp = os.path.join(ENGINE, tenue_cat, "fiche.json")
                    if not os.path.isfile(tp):
                        manques.append("tenue_catalogue manquante")
                s["valide"] = not manques
                s["problemes"].extend(manques)
                if s["valide"]:
                    s["infos"] = ["%d pièce(s) Catalogue résolues" % len(vets)]
        else:
            s["problemes"].append("tenue.json absente")
    elif cle == "animations":
        f = os.path.join(dossier, "animations.json")
        s["presente"] = os.path.exists(f)
        if s["presente"]:
            o = lire_json(f)
            choix = (o or {}).get("choix") if isinstance(o, dict) else None
            s["valide"] = isinstance(choix, dict) and any(choix.get(k) for k in ("attente", "marche", "course"))
            if not s["valide"]:
                s["problemes"].append("choix d'animations incomplets")
        else:
            s["problemes"].append("animations.json absent")
    elif cle == "voix":
        f = os.path.join(dossier, "voix", "voix.json")
        s["presente"] = os.path.exists(f)
        if s["presente"]:
            o = lire_json(f)
            s["valide"] = isinstance(o, dict) and bool(o.get("modele"))
        else:
            s["problemes"].append("voix/voix.json absent")
    else:
        s["problemes"].append("section inconnue")
    return s


def verifier(dossier):
    """Contrôle structure disque (remplace verifier_personnage.verifier_json). Pas de jugement artistique."""
    sections = {cle: _section_presence(dossier, cle) for cle in ETAPES}
    return {"dossier": dossier, "sections": sections, "ok": True}


def juger_section(dossier, nom):
    """Une section : (problemes, infos) d'après la présence disque."""
    s = _section_presence(dossier, nom)
    return list(s.get("problemes") or []), list(s.get("infos") or [])


def etapes(v):
    """Les huit étapes. a_faire / valide (structure OK, attend oui Steve) / fait / sautee (voix)."""
    l = []
    for cle in ETAPES:
        if cle == "voix":
            l.append({"cle": cle, "etat": "sautee", "problemes": []})
            continue
        s = (v.get("sections") or {}).get(cle) or {}
        problemes = list(s.get("problemes") or [])
        if not s.get("presente") and not problemes:
            problemes.append("section absente")
        etat = "a_faire" if not s.get("valide") else ("fait" if s.get("validee_par_steve") else "valide")
        l.append({"cle": cle, "etat": etat, "problemes": problemes})
    return l


def _etat(prenom):
    d = dossier_de(prenom)
    oublier_oui_corps(d)
    e = etapes(verifier(d))
    compte = lambda n: len([x for x in e if x["etat"] == n])  # noqa: E731
    nom = os.path.basename(d)
    return {"prenom": nom, "visage": visage(nom), "etapes": e,
            "progression": {"fait": compte("fait"), "valide": compte("valide"), "a_faire": compte("a_faire"),
                            "sautee": compte("sautee"), "total": len(e)}}


def etat_personnage(prenom):
    """{ personnage: { prenom, visage, etapes[8], progression } }"""
    return {"personnage": _etat(prenom)}


# Le geste qui fait avancer une étape à faire (une étape valide se fait avancer par valider).
GESTE_DE_L_ETAPE = {"fiche": "enregistrer_fiche", "stats": "enregistrer_stats", "corps": "ouvrir_corps"}


def etape_suivante(prenom):
    """La première étape de l'ordre de la page qui n'est pas faite (la voix, sautée, ne compte pas) :
    { prenom, etape, etat, raison, geste, termine: false }, ou { prenom, etape: null, termine: true }."""
    e = _etat(prenom)
    for x in e["etapes"]:
        if x["etat"] in ("fait", "sautee"):
            continue
        if x["etat"] == "valide":
            raison, geste = "valide : attend le oui de Steve", "valider"
        else:
            raison = (x["problemes"][0] if x["problemes"] else "à faire").splitlines()[0]
            geste = GESTE_DE_L_ETAPE.get(x["cle"], "preuves")
        return {"prenom": e["prenom"], "etape": x["cle"], "etat": x["etat"], "raison": raison, "geste": geste, "termine": False}
    return {"prenom": e["prenom"], "etape": None, "termine": True}


# ======================= Créer : le modèle de départ, en code =======================
# Chaque fichier requis (verifier_personnage.FICHIERS_REQUIS) a sa fonction. Le contenu est celui de l'ancien dossier modèle,
# octet pour octet (UTF-8 sans BOM, fins de ligne LF, une fin de ligne finale) ; les noms viennent des listes du vérificateur.

LIGNE_GABARIT = "Gabarit : le code de SoulForge (Tools/Characters/SoulForge/soulforge_lib.py)."

INTRO_FICHE = [
    "Cette fiche dit qui est le personnage, pas seulement son corps. Elle vaut pour tous les jeux du studio et pour les usages hors jeu. "
    "Ce qu'on ne sait pas reste « à définir ». Une proposition qui n'a pas encore été validée par Steve est marquée « [proposition Colette] ». "
    "Les stats sont dans stats.json, les photos dans references\\, la tenue dans tenue.json, la voix dans voix\\voix.json, les animations "
    "dans animations.json et les corps dans corps\\. La fiche les cite, elle ne les recopie pas.",
    "Vocabulaire repris des fiches existantes : Attitude, Goûts, Voix, Combat et habiletés (attitude sous pression), Relations, "
    "Sexualité et consentement, Destin futur, Ambitions, Ouverture, Développement / influence du joueur, Description (pour un modèle d'image).",
    "Direction artistique : mature, hétéronormative, un futur crédible qui a du style, jamais le cliché vulgaire.",
]

# (titre, « à quoi ça sert », [(champ, valeur de départ)]). Chaque champ doit être dans une liste du vérificateur
# (obligatoire, facultatif ou renvoi) : controle_gabarit() le vérifie avant chaque création.
GABARIT_FICHE = [
    ("Identité", "dire en quelques lignes qui est le personnage, pour qu'un jeu, un modèle ou Steve sache tout de suite de qui on parle.", [
        ("Nom", ""), ("Surnoms", ""), ("Sexe", ""), ("Âge (et année de naissance si elle est connue)", ""), ("Origine", ""),
        ("Métier ou occupation", ""), ("Race (humain par défaut)", ""), ("En une phrase", "")]),
    ("Apparence", "relier la fiche aux images et au corps. Le personnage est reconnaissable du premier coup.", [
        ("Visage de face", "references/visage.png"),
        ("Pose en pied", "references/pose.png (pour un MetaHuman, A-pose ou bras le long du corps ; la vraie T-pose seulement pour un personnage tiré d'une image)"),
        ("Corps", "voir corps/ (MetaHuman, Tripo, versions par jeu)"), ("Coiffure par défaut", "voir tenue.json"),
        ("Tenue par défaut (qui peut s'enlever)", "voir tenue.json"), ("Description pour un modèle d'image", ""), ("Signes distinctifs", "")]),
    ("Stats", "donner au jeu les chiffres du personnage, avec les noms et l'échelle du Livre de règles.", [
        ("Voir stats.json (format", "STANDARD-PERSONNAGE.md, section 5.1).")]),
    ("Personnalité", "prédire comment le personnage agit et parle, y compris quand personne ne le dirige.", [
        ("Attitude (reprise du classeur)", ""), ("Traits principaux", ""), ("Défauts", ""), ("Humour", ""), ("Peurs", ""),
        ("Ce qui le met en colère", ""), ("Ce qui le touche", "")]),
    ("Goûts", "donner de la vie aux scènes ordinaires (un repas, une sortie, un cadeau) et guider la garde-robe.", [
        ("Nourriture (ce qu'il aime, ce qu'il refuse)", ""), ("Boisson", ""), ("Musique", ""), ("Style vestimentaire", ""),
        ("Loisirs", ""), ("Ce qu'il déteste", "")]),
    ("Combat et habiletés (attitude sous pression)", "dire comment le personnage réagit quand ça tourne mal, ce qu'il sait faire et jusqu'où il va.", [
        ("Style de combat", ""), ("Armes préférées", ""), ("Autres habiletés utiles", ""), ("Attitude sous pression", ""),
        ("Limites (ce qu'il ne fait jamais)", "")]),
    ("Relations", "situer le personnage parmi les autres et dire comment il se lie.", [
        ("Famille, amis, alliés", ""), ("Rivaux", ""), ("Comment il se fait des amis", ""), ("Ce qu'il attend des autres", "")]),
    ("Sexualité et consentement", "dire ce que le personnage accepte ou refuse dans l'intimité, pour que chaque jeu le traite avec la même "
     "cohérence et le même respect. Ton mature, jamais vulgaire ; direction artistique hétéronormative.", [
        ("Orientation", ""), ("Ce qui l'attire", ""), ("Comment il flirte", ""), ("Ce qu'il accepte", ""), ("Ce qu'il refuse", ""),
        ("Comment il exprime son consentement", ""), ("Comment il exprime son refus", ""), ("Limites strictes", "")]),
    ("Valeurs et morale", "dire ce que le personnage défend, ce qu'il trahirait ou non, et où passe sa ligne.", [
        ("Ce qui compte le plus pour lui", ""), ("Ce qu'il ne ferait jamais", ""),
        ("Sa ligne grise (ce qu'il ferait seulement dans certaines conditions)", ""), ("Rapport à l'argent, au pouvoir, à la loi", "")]),
    ("Destin futur et ambitions", "donner au personnage une direction dans le temps, ce qu'il veut devenir et ce qu'il craint de voir arriver, "
     "de façon crédible selon le Livre de lore.", [
        ("Ambitions", ""), ("Ce qu'il veut pour son avenir", ""), ("Ce qu'il craint pour le futur", ""),
        ("Destin futur (évolution possible, reprise du classeur)", "")]),
    ("Voix", "décrire la voix en mots. Le choix et les réglages sont dans voix/voix.json.", [
        ("Description de la voix", "à définir"), ("Voix choisie", "voir voix/voix.json")]),
    ("Mouvement et animation", "rendre le personnage reconnaissable même de loin ou de dos, par sa façon de bouger. Les clips choisis sont dans animations.json.", [
        ("Démarche", ""), ("Posture", ""), ("Gestes signatures", ""), ("Façon de s'asseoir, d'attendre, de regarder", ""),
        ("Clips choisis", "voir animations.json")]),
    ("Place dans un jeu", "dire à quoi le personnage peut servir dans un jeu, sans décider de la vision du jeu, qui appartient à Steve et au chargé de projet.", [
        ("Rôle possible (joueur, compagnon, PNJ, adversaire)", ""), ("Ouverture (reprise du classeur)", ""), ("Développement / influence du joueur", "")]),
    ("Lore", "rattacher le personnage au monde et à son histoire. Source : le Livre de lore (Sources\\Livre_de_lore\\Lore_Prophetie.html), en lecture seule.", [
        ("Place dans le monde", "à définir"), ("Histoire", "à définir")]),
    ("Notes", "garder les questions ouvertes, les sources et les décisions de Steve.", [
        ("Questions ouvertes", ""), ("Sources", ""), ("Décisions de Steve", "")]),
]


def classe_champ(cle):
    """obligatoire | facultatif | renvoi | hors_liste, selon les listes de structure locales."""
    k = cle_champ(cle)
    if k in {cle_champ(c) for c in CHAMPS_RENVOI} or k.startswith("voir stats.json"):
        return "renvoi"
    if k in {cle_champ(c) for c in CHAMPS_OBLIGATOIRES}:
        return "obligatoire"
    if k in {cle_champ(c) for c in CHAMPS_FACULTATIFS}:
        return "facultatif"
    return "hors_liste"


def controle_gabarit():
    """Le gabarit de la fiche et les listes locales ne divergent jamais : rend la liste des écarts (vide : d'accord)."""
    ecarts = []
    champs = [c for _, _, cs in GABARIT_FICHE for c, _ in cs]
    for c in champs:
        if classe_champ(c) == "hors_liste":
            ecarts.append("champ hors des listes : %s" % c)
    vus = {cle_champ(c) for c in champs}
    for c in CHAMPS_OBLIGATOIRES:
        if cle_champ(c) not in vus:
            ecarts.append("champ obligatoire absent du gabarit : %s" % c)
    titres = [sans_accent(t) for t, _, _ in GABARIT_FICHE]
    for s in SECTIONS_FICHE:
        if not any(sans_accent(s) in t for t in titres):
            ecarts.append("section exigée absente du gabarit : %s" % s)
    if set(FABRIQUES) != {f for f in FICHIERS_REQUIS if not f.endswith("/")}:
        ecarts.append("FICHIERS_REQUIS et fabriques de la bibliothèque diffèrent")
    return ecarts


def fiche_md(prenom):
    l = ["Fiche personnage : " + prenom, "", "Standard : Catalog/Characters/STANDARD-PERSONNAGE.md", LIGNE_GABARIT,
         "Statut de la fiche : brouillon", ""]
    l += ("\n\n".join(INTRO_FICHE)).split("\n")
    for i, (titre, but, champs) in enumerate(GABARIT_FICHE, 1):
        l += ["", "", "%d. %s" % (i, titre), "", "À quoi ça sert : " + but, ""]
        l += ["- %s :%s" % (c, (" " + v) if v else "") for c, v in champs]
    return "\n".join(l) + "\n"


def _json_modele(o):
    return json.dumps(o, ensure_ascii=False, indent=2) + "\n"


def stats_json(prenom):
    derivees = ["Réaction", "Initiative", "Essence", "indice_de_magie", "perception_personne", "instinct_maximum"]
    return _json_modele({"format": "stats-personnage/1", "source": "Sources/Livre_de_regles/Livre_de_regles_Prophetie.html",
                         "race": None, "eveil": None, "attributs": {a: None for a in ATTRIBUTS},
                         "derivees": {d: None for d in derivees}, "competences_actives": [], "connaissances": [], "langues": [],
                         "statut": "brouillon"})


def statut_json(prenom):
    return _json_modele({"format": "statut-personnage/1", "personnage": prenom,
                         "sections": {s: {"valide": False, "par": None, "date": None, "note": ""} for s in SECTIONS}})


def tenue_json(prenom):
    return _json_modele({"format": "tenue-personnage/1", "amovible": True, "coiffure": {"nom": None, "garde_robe": None, "lien": None},
                         "vetements": [], "accessoires": []})


def animations_json(prenom):
    return _json_modele({"format": "animations-personnage/1", "bibliotheque": "Catalog/Characters/Animations",
                         "choix": {"attente": None, "marche": None, "course": None, "combat": [], "gestes": []}})


def voix_json(prenom):
    return _json_modele({"format": "voix-personnage/1", "modele": None,
                         "reglages": {"hauteur_demi_tons": None, "vitesse": None, "effet": None, "jeu": None}, "echantillons": []})


def corps_json(prenom):
    return _json_modele({"format": "corps-metahuman/1", "asset": None, "preset_depart": None, "note": ""})


FABRIQUES = {"fiche.md": fiche_md, "stats.json": stats_json, "tenue.json": tenue_json, "animations.json": animations_json,
             "statut.json": statut_json, "voix/voix.json": voix_json, "corps/MetaHuman/corps.json": corps_json}


def fabriquer(dossier, prenom):
    """Écrit dans `dossier` (qui doit être neuf) les dossiers et fichiers d'un personnage neuf. Un dossier créé qui reste
    vide reçoit un .gitkeep (vide), pour que git le garde."""
    for rel in DOSSIERS_CREES + [f for f in FICHIERS_REQUIS if f.endswith("/")]:
        os.makedirs(os.path.join(dossier, rel.rstrip("/")), exist_ok=True)
    for rel in FICHIERS_REQUIS:
        if rel.endswith("/"):
            continue
        f = os.path.join(dossier, rel)
        os.makedirs(os.path.dirname(f), exist_ok=True)
        with open(f, "xb") as h:
            h.write(FABRIQUES[rel](prenom).encode("utf-8"))
    for racine, dirs, fichiers in os.walk(dossier):
        if not dirs and not fichiers:
            open(os.path.join(racine, ".gitkeep"), "xb").close()


RESERVES = re.compile(r"^(con|prn|aux|nul|com[0-9]|lpt[0-9])$", re.I)  # noms interdits par Windows


def nettoyer(prenom):
    return unicodedata.normalize("NFC", "" if prenom is None else str(prenom)).strip()


def raison_prenom(prenom):
    """[code, texte français, valeurs] d'un refus, ou None. La page traduit le code dans la langue de l'interface."""
    if not prenom:
        return ["prenomVide", "Donne un prénom.", None]
    if len(prenom) > 40:
        return ["prenomLong", "Prénom trop long (40 caractères au plus).", None]
    if prenom.startswith("_"):
        return ["prenomSouligne", "Un prénom ne commence pas par _.", None]
    if not all(c == "-" or unicodedata.category(c)[0] in "LN" for c in prenom):
        return ["prenomCaracteres", "Lettres, chiffres ou tiret seulement.", None]
    if RESERVES.match(prenom):
        return ["prenomReserve", "Ce nom est réservé par Windows.", None]
    try:
        noms = os.listdir(dossier_personnages()) + [n for n, _ in _bases()]
    except OSError:
        return ["dossierIntrouvable", "Dossier des personnages introuvable.", None]
    pris = next((n for n in noms if n.lower() == prenom.lower()), None)
    if pris:
        return ["prenomExiste", "« %s » existe déjà." % pris, {"p": pris}]
    return None


def preparer_wannabe(prenom):
    """Complete an existing draft only. Never replace files or create a Cast member."""
    if not prenom or prenom != os.environ.get("SOULFORGE_CIBLE") or os.path.basename(prenom) != prenom or _est_famille_ou_cache(prenom):
        raise Refus("Wannabe requis", 400)
    d = chemin_perso(prenom)
    if not os.path.isdir(d) or os.path.realpath(d) != os.path.abspath(d):
        raise Refus("Dossier Wannabe invalide", 400)
    for rel in DOSSIERS_CREES + FICHIERS_REQUIS:
        dst = os.path.join(d, rel)
        if os.path.commonpath([d, os.path.realpath(dst)]) != d:
            raise Refus("Dossier invalide", 400)
        if rel.endswith("/"):
            os.makedirs(dst, exist_ok=True)
        elif not os.path.exists(dst):
            with open(dst, "xb") as h:
                h.write(FABRIQUES[rel](prenom).encode("utf-8"))
    return {"prenom": prenom}


def creer_personnage(prenom):
    """Crée Catalog/Characters/Cast/<Prénom>/ et tous ses fichiers requis, sans rien lire d'un modèle. { prenom }.
    Fabriqué d'abord sous un nom caché (.creation-*, ignoré par la liste), puis renommé : jamais une carte à moitié écrite."""
    prenom = nettoyer(prenom)
    r = raison_prenom(prenom)
    if r:
        raise Refus(r[1], 400, r[0], r[2])
    ecarts = controle_gabarit()
    if ecarts:
        raise Refus("gabarit en désaccord avec le vérificateur : " + " ; ".join(ecarts), 500)
    base = dossier_personnages()
    dest = os.path.join(base, prenom)
    tmp = os.path.join(base, ".creation-%s-%d-%d" % (prenom, os.getpid(), int(maintenant_ms())))
    try:
        os.mkdir(tmp)
        fabriquer(tmp, prenom)
        if os.path.exists(dest):
            raise Refus("« %s » existe déjà." % prenom, 400, "prenomExiste", {"p": prenom})
        os.rename(tmp, dest)
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    return {"prenom": prenom}


# ======================= La fiche et les stats (lot 2) =======================
TITRE = re.compile(r"^\s*(#+\s*)?\d+\.\s+\S")
CHAMP = re.compile(r"^(\s*-\s+([^:]+?)\s*:\s*)(.*)$")


def decouper(texte):
    """fiche.md découpée en sections (titres « 1. Identité ») ; champs « - Clé : valeur » comme le vérificateur."""
    lignes = texte.split("\n")
    sections = [{"titre": None, "i": -1, "elements": []}]
    for i, l in enumerate(lignes):
        sec = sections[-1]
        m = CHAMP.match(l)
        if TITRE.match(l) or l.startswith("#"):
            sections.append({"titre": l, "i": i, "elements": []})
            continue
        if m:
            sec["elements"].append({"type": "champ", "i": i, "prefixe": m.group(1), "cle": m.group(2).strip(), "valeur": m.group(3),
                                    "retrait": bool(re.match(r"^\s+-", l))})
            continue
        der = sec["elements"][-1] if sec["elements"] else None
        if der and der["type"] == "texte":
            der["lignes"].append(l)
        else:
            sec["elements"].append({"type": "texte", "i": i, "lignes": [l]})
    return sections


def lire_fiche(prenom):
    """{ fiche: { version, sections }, problemes, infos } ; chaque champ porte sa classe (obligatoire, facultatif, renvoi, hors_liste)."""
    d = dossier_de(prenom)
    brut = lire_brut(os.path.join(d, "fiche.md"))
    if brut is None:
        raise Refus("fiche.md absente", 404, "ficheAbsente")
    sections = decouper(sans_bom(brut).replace("\r\n", "\n"))
    for s in sections:
        for e in s["elements"]:
            if e["type"] == "champ":
                e["classe"] = classe_champ(e["cle"])
    problemes, infos = juger_section(d, "fiche")
    return {"fiche": {"version": empreinte(brut), "sections": sections}, "problemes": problemes, "infos": infos}


def enregistrer_fiche(prenom, version=None, texte=None):
    """Écrit fiche.md (copie datée de l'ancienne à côté), même BOM et mêmes fins de ligne ; 409 si elle a changé entre-temps."""
    d = dossier_de(prenom)
    f = os.path.join(d, "fiche.md")
    brut = lire_brut(f)
    if brut is None:
        raise Refus("fiche.md absente", 404, "ficheAbsente")
    if not isinstance(texte, str) or not texte.strip():
        raise Refus("texte de la fiche absent", 400, "ficheVide")
    if version != empreinte(brut):
        raise Refus("fiche.md a changé depuis son ouverture : recharge-la.", 409, "aChange", {"f": "fiche.md"})
    fo = forme(brut)
    t = re.sub(r"\r\n?", "\n", texte)
    if fo["finale"] and not t.endswith("\n"):
        t += "\n"
    t = ("﻿" if fo["bom"] else "") + t.replace("\n", fo["nl"])
    if t == brut:
        return {"copie": None, "version": empreinte(brut), "inchange": True}
    copie = copie_datee(f)
    ecrire(f, t)
    return {"copie": copie, "version": empreinte(t)}


def lire_stats(prenom):
    """{ stats: { version, donnees }, problemes, infos }"""
    d = dossier_de(prenom)
    brut = lire_brut(os.path.join(d, "stats.json"))
    if brut is None:
        raise Refus("stats.json absent", 404, "statsAbsent")
    try:
        donnees = json.loads(sans_bom(brut))
    except ValueError as e:
        raise Refus("stats.json illisible : %s" % e, 422, "statsIllisible")
    problemes, infos = juger_section(d, "stats")
    return {"stats": {"version": empreinte(brut), "donnees": donnees}, "problemes": problemes, "infos": infos}


def enregistrer_stats(prenom, version=None, donnees=None):
    """Écrit stats.json (JSON indenté de 2, même BOM et mêmes fins de ligne), copie datée de l'ancien à côté."""
    d = dossier_de(prenom)
    f = os.path.join(d, "stats.json")
    brut = lire_brut(f)
    if brut is None:
        raise Refus("stats.json absent", 404, "statsAbsent")
    if not isinstance(donnees, dict):
        raise Refus("stats : un objet JSON est attendu", 400, "statsObjet")
    if version != empreinte(brut):
        raise Refus("stats.json a changé depuis son ouverture : recharge-le.", 409, "aChange", {"f": "stats.json"})
    t = json_avec_forme(donnees, brut)
    if t == brut:
        return {"copie": None, "version": empreinte(brut), "inchange": True}
    copie = copie_datee(f)
    ecrire(f, t)
    return {"copie": copie, "version": empreinte(t)}


# ======================= Les preuves de chaque étape =======================
EXT_IMAGES = {".png", ".jpg", ".jpeg", ".webp"}


def images_de(d):
    try:
        noms = [e.name for e in os.scandir(d) if e.is_file() and os.path.splitext(e.name)[1].lower() in EXT_IMAGES]
    except OSError:
        return []
    noms.sort(key=cle_fr)
    l = [{"nom": n, "chemin": rel_image(os.path.join(d, n))} for n in noms]
    return [x for x in l if x["chemin"]]


def fichier_note(d, c):
    """Un chemin noté dans un JSON du personnage : relatif à son dossier (« animations/x.mp4 », « ./x »), sinon au dépôt."""
    if not isinstance(c, str) or not c.strip() or c.startswith("/"):
        return None
    for base in (d, ENGINE):
        f = os.path.normpath(os.path.join(base, c))
        if os.path.exists(f):
            return f
    return None


def oui_de(d, etape):
    """Le oui de Steve pour une étape, tel que statut.json le note : { valide, par, date, note } ou None."""
    st = lire_json(os.path.join(d, "statut.json"))
    s = st.get("sections", {}).get(etape) if isinstance(st, dict) and isinstance(st.get("sections"), dict) else None
    if isinstance(s, list):
        s = {}
    if not isinstance(s, dict):
        return None
    return {"valide": s.get("valide") is True, "par": s.get("par") or None, "date": s.get("date") or None, "note": s.get("note") or ""}


def suivi_de(d):
    mh = os.path.join(d, "corps", "MetaHuman")
    return {"corps": mtime_ms(os.path.join(mh, "corps.json")), "controle": mtime_ms(os.path.join(mh, "controle.png"))}


def preuves_de(d, etape):
    ref = os.path.join(d, "references")
    if etape not in ETAPES:
        raise Refus("étape inconnue : %s" % ("null" if etape is None else etape), 400, "etapeInconnue", {"e": etape})

    def json_de(n):
        f = os.path.join(d, n)
        return lire_json(f) if os.path.exists(f) else None

    if etape in ("fiche", "stats"):
        return {"type": etape}  # la page lit et édite le contenu par lire_fiche / lire_stats
    if etape == "references":
        rang = lambda n: 0 if re.match(r"visage\.", n, re.I) else 1 if re.match(r"t?pose\.", n, re.I) else 2  # noqa: E731
        return {"type": etape, "images": sorted(images_de(ref), key=lambda i: rang(i["nom"]))}
    if etape == "corps":
        mh = os.path.join(d, "corps", "MetaHuman")
        # lot 3 : controle.png (la dernière image de contrôle) à côté de pose.png ; les anciennes, datées, sont comptées
        anciennes = [i["nom"] for i in images_de(mh) if re.match(r"^controle\.\d{4}-\d{2}-\d{2}_\d{6}(-\d+)?\.png$", i["nom"], re.I | re.A)]
        return {"type": etape, "corps": json_de(os.path.join("corps", "MetaHuman", "corps.json")), "controles": images_de(mh),
                "pose": rel_image(os.path.join(ref, "pose.png")), "controle": rel_image(os.path.join(mh, "controle.png")),
                "anciennes": anciennes, "suivi": suivi_de(d)}
    if etape == "visage":
        t = json_de("tenue.json")
        c = t.get("coiffure") if isinstance(t, dict) else None
        return {"type": etape, "visage": rel_image(os.path.join(ref, "visage.png")), "coiffure": c if vrai_js(c) else None}
    if etape == "tenue":
        return {"type": etape, "tenue": json_de("tenue.json")}
    if etape == "animations":
        a = json_de("animations.json")
        a = a if isinstance(a, dict) else {}
        ap = a.get("apercus") if isinstance(a.get("apercus"), dict) else {}
        video = rel_image(fichier_note(d, ap.get("video")))
        imgs = ap.get("images") if isinstance(ap.get("images"), list) else []
        images = [{"nom": ntpath.basename(str(c)), "chemin": rel_image(fichier_note(d, c))} for c in imgs]
        ou_null = lambda x: x if vrai_js(x) else None  # noqa: E731
        return {"type": etape, "video": video, "video_note": ou_null(ap.get("video")), "video_detail": ou_null(ap.get("video_detail")),
                "images": [i for i in images if i["chemin"]], "choix": ou_null(a.get("choix")), "statut": ou_null(a.get("statut"))}
    return {"type": etape}


def preuves(prenom, etape=None):
    """{ preuves: { retrait, type, ..., oui } } : ce qui prouve l'étape (images, vidéo, contenu des JSON) et le oui de Steve."""
    d = dossier_de(prenom)
    retrait = oublier_oui_corps(d) if etape == "corps" else None
    p = {"retrait": retrait}
    p.update(preuves_de(d, etape))
    p["oui"] = oui_de(d, etape) if etape in ETAPES else None
    return {"preuves": p}


# ======================= Je valide / Retirer mon oui (statut.json, statut-personnage/1) =======================

def _changer_statut(prenom, etape, oui):
    etape = "" if etape is None else str(etape)
    d = dossier_de(prenom)
    if etape not in VALIDABLES:
        raise Refus("étape non validable : " + etape, 400, "nonValidable", {"e": etape})
    avant = _etat(prenom)
    x = next(y for y in avant["etapes"] if y["cle"] == etape)
    if oui and x["etat"] != "valide":
        if x["etat"] == "fait":
            raise Refus("étape déjà validée par Steve", 409, "dejaValidee")
        raise Refus("étape pas valide : " + (" · ".join(x["problemes"]) or x["etat"]), 409, "pasValide")
    if not oui and x["etat"] != "fait":
        raise Refus("étape pas validée par Steve : rien à retirer", 409, "pasFaite")
    f = os.path.join(d, "statut.json")
    brut = lire_brut(f)
    st = None
    if brut is not None:
        try:
            st = json.loads(sans_bom(brut))
        except ValueError as e:
            raise Refus("statut.json illisible : %s" % e, 422, "statutIllisible")
    if not isinstance(st, dict):
        st = {"format": "statut-personnage/1", "personnage": os.path.basename(d), "sections": {}}
    if not isinstance(st.get("sections"), dict):
        st["sections"] = {}
    ancien = st["sections"].get(etape)
    s = ancien if isinstance(ancien, dict) else {"valide": False, "par": None, "date": None, "note": ""}
    if "note" not in s:
        s["note"] = ""
    s.update({"valide": True, "par": "Steve", "date": date_du_jour()} if oui else {"valide": False, "par": None, "date": None})
    # lot 3 : le corps garde l'instant exact du oui ; un corps.json enregistré après lui retire ce oui (oublier_oui_corps)
    if etape == "corps":
        if oui:
            s["vu_le"] = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
        else:
            s.pop("vu_le", None)
    st["sections"][etape] = s
    copie = copie_datee(f)
    ecrire(f, json_avec_forme(st, brut))
    return {"copie": copie, "personnage": _etat(prenom)}


def valider(prenom, etape=None):
    """statut.json : valide=true, par=Steve, date du jour (copie datée) ; refus si l'étape n'est pas valide. { copie, personnage }"""
    return _changer_statut(prenom, etape, True)


def retirer_oui(prenom, etape=None):
    """statut.json : valide=false, par=null, date=null (la note reste) ; refus si l'étape n'est pas faite. { copie, personnage }"""
    return _changer_statut(prenom, etape, False)


def _parse_iso_ms(t):
    try:
        d = datetime.datetime.fromisoformat(str(t).replace("Z", "+00:00"))
        if d.tzinfo is None:
            d = d.astimezone()
        return d.timestamp() * 1000
    except (ValueError, TypeError):
        return None


def oublier_oui_corps(d):
    """Un corps ré-enregistré perd le oui de Steve : si corps.json est plus récent que le oui (vu_le, l'instant du clic ; à
    défaut, pour un oui d'avant le lot 3, sa date au jour près), la section corps de statut.json revient à valide=false,
    par=null, date=null, avec une copie datée. Rend { copie } si le oui a été retiré, sinon None."""
    f = os.path.join(d, "statut.json")
    brut = lire_brut(f)
    if brut is None:
        return None
    try:
        st = json.loads(sans_bom(brut))
    except ValueError:
        return None
    s = st.get("sections", {}).get("corps") if isinstance(st, dict) and isinstance(st.get("sections"), dict) else None
    if not isinstance(s, dict) or s.get("valide") is not True:
        return None
    fc = os.path.join(d, "corps", "MetaHuman", "corps.json")
    mt = mtime_ms(fc)
    if mt is None:
        return None
    vu = _parse_iso_ms(s["vu_le"]) if s.get("vu_le") else None
    if vu is not None:
        plus_recent = mt > vu
    elif s.get("date"):
        jour = date_du_jour(datetime.datetime.fromtimestamp(mt / 1000))
        c = lire_json(fc)
        plus_recent = jour > str(s["date"]) or (jour == str(s["date"]) and isinstance(c, dict) and c.get("note") == "ajusté par Steve dans SoulForge")
    else:
        plus_recent = True
    if not plus_recent:
        return None
    s.update({"valide": False, "par": None, "date": None})
    s.pop("vu_le", None)
    copie = copie_datee(f)
    ecrire(f, json_avec_forme(st, brut))
    return {"copie": copie}


# ======================= Le corps, ouvert dans SoulForge (Unreal, lot 3) =======================

def champ_fiche(d, nom):
    t = lire_brut(os.path.join(d, "fiche.md"))
    if t is None:
        return None
    m = re.search(r"^\s*-\s*" + nom + r"\s*:\s*(.*)$", sans_bom(t), re.I | re.M)
    return m.group(1).strip() if m else None


def taille_fiche(d):
    """« - Taille : 172 cm » ou « 1,72 m » (ou « Hauteur ») ; rien d'écrit ou absurde : None (la taille reste celle du corps)."""
    v = champ_fiche(d, "(?:Taille|Hauteur)")
    if not v:
        return None
    m = re.match(r"^([0-9]{2,3}(?:[.,][0-9]+)?)\s*cm\b", v, re.I)
    if m:
        x = float(m.group(1).replace(",", "."))
        return x if 100 <= x <= 250 else None
    m = re.match(r"^([12](?:[.,][0-9]{1,2}))\s*m\b", v, re.I)
    if m:
        x = math.floor(float(m.group(1).replace(",", ".")) * 100 + 0.5)
        return x if 100 <= x <= 250 else None
    return None


def sexe_fiche(d):
    v = (champ_fiche(d, "Sexe") or "").lower()
    return "femme" if v.startswith("femme") else "homme" if v.startswith("homme") else None


def fichier_asset(asset_unreal):
    """/Game/Personnages/X/MHC_X -> <projet SoulForge>/Content/Personnages/X/MHC_X.uasset, ou None.
    /GrokCharacters/... -> Catalog/Characters/Unreal/GrokCharacters/Content/..."""
    p = str(asset_unreal or "").split(".")[0]
    if ".." in p:
        return None
    if re.match(r"^/Game/[A-Za-z0-9_/-]+$", p):
        return os.path.join(os.path.dirname(PROJET_SF), "Content", *p[6:].split("/")) + ".uasset"
    if re.match(r"^/[A-Za-z0-9_]+/[A-Za-z0-9_/\-]+$", p):
        return fichier_plugin(p)
    return None


def unreal_ouvert():
    essai = os.environ.get("SOULFORGE_UNREAL_OUVERT")
    if essai in ("oui", "non"):
        return essai == "oui"
    try:
        # Lu en octets : avec -X utf8 (le mode de la page), text=True décode en UTF-8, et le message de tasklist
        # « aucune tâche... » contient l'octet 0xff (espace insécable de la page de codes OEM). Le fil de lecture
        # plantait alors et stdout revenait à None. Seul le nom UnrealEditor.exe (ASCII) est cherché.
        brut = subprocess.run(["tasklist", "/FI", "IMAGENAME eq UnrealEditor.exe", "/NH"], capture_output=True,
                              creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0), timeout=30).stdout
        return bool(re.search(rb"UnrealEditor\.exe", brut or b"", re.I))
    except (OSError, subprocess.SubprocessError):
        return False


def _fichier_lancement():
    """Où est noté l'heure du dernier lancement (un seul Unreal à la fois, même entre deux processus)."""
    sans = os.environ.get("SOULFORGE_SANS_UNREAL")
    if sans:
        return sans + ".lancement"
    h = hashlib.md5(dossier_personnages().lower().encode("utf-8")).hexdigest()[:10]
    return os.path.join(tempfile.gettempdir(), "soulforge-dernier-lancement-%s.txt" % h)


def _dernier_lancement():
    try:
        with open(_fichier_lancement(), encoding="utf-8") as h:
            return float(h.read().strip() or 0)
    except (OSError, ValueError):
        return 0


def _commande_lancer(fichier_args):
    return ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", LANCER, "-Projet", PROJET_SF,
            "-Script", SCRIPT_CORPS, "-PasserLaMain", "-ArgumentsFichier", fichier_args]


def _commande_assembler(fichier_args):
    """Comme _commande_lancer, pour l'assemblage : sf_assembler.py, sans main passée (lancer.ps1 ferme Unreal à FIN)."""
    return ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", LANCER, "-Projet", PROJET_SF,
            "-Script", SCRIPT_ASSEMBLER, "-Minutes", "30", "-ArgumentsFichier", fichier_args]


def _lancer(fichier_args, args, assembler=False):
    """Lance lancer.ps1 sans fenêtre (pas détaché : PowerShell partirait sans console). Avec SOULFORGE_SANS_UNREAL :
    rien ne démarre ; la commande et le fichier d'arguments sont notés dans ce fichier (une ligne JSON), puis le
    fichier d'arguments est effacé comme lancer.ps1 l'aurait fait."""
    cmd = _commande_assembler(fichier_args) if assembler else _commande_lancer(fichier_args)
    sans = os.environ.get("SOULFORGE_SANS_UNREAL")
    if sans:
        with open(fichier_args, encoding="utf-8") as h:
            contenu = json.loads(h.read())
        with open(sans, "a", encoding="utf-8") as h:
            h.write(en_json({"commande": cmd, "cwd": os.path.dirname(LANCER), "fichier_arguments": fichier_args, "arguments": contenu}) + "\n")
        os.remove(fichier_args)
        return None
    p = subprocess.Popen(cmd, cwd=os.path.dirname(LANCER), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                         creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0), close_fds=True)
    return p.pid


def ouvrir_corps(prenom):
    """Unreal (SoulForge) sur le corps : les refus d'abord (corps.json, l'asset, un Unreal ouvert, un lancement en cours),
    puis le lancement sans fenêtre. { lance, pid, arguments, suivi }"""
    d = dossier_de(prenom)
    nom = os.path.basename(d)
    fc = os.path.join(d, "corps", "MetaHuman", "corps.json")
    if not os.path.exists(fc):
        raise Refus("corps/MetaHuman/corps.json absent : rien à ouvrir. / corps/MetaHuman/corps.json is missing: nothing to open.", 409, "corpsAbsent")
    c = lire_json(fc)
    if not isinstance(c, dict) or not c.get("asset_unreal"):
        raise Refus("corps.json illisible ou sans asset_unreal. / corps.json is unreadable or has no asset_unreal.", 409, "corpsIllisible")
    fa = fichier_asset(c["asset_unreal"])
    if not fa or not os.path.exists(fa):
        a = c["asset_unreal"]
        raise Refus("L’asset du corps est introuvable : %s. / The body asset is missing: %s." % (a, a), 409, "assetAbsent", {"a": a})
    if unreal_ouvert():
        raise Refus("Unreal est déjà ouvert : ferme-le d’abord (un seul à la fois). / Unreal is already open: close it first (one at a time).", 409, "unrealDejaOuvert")
    if maintenant_ms() - _dernier_lancement() < DELAI_LANCEMENT:
        raise Refus("Unreal est en train de s’ouvrir. / Unreal is already starting.", 409, "lancementEnCours")

    def ref(n):
        f = os.path.join(d, "references", n)
        return f if os.path.exists(f) else None

    args = {"prenom": nom, "dossier": d, "asset_unreal": str(c["asset_unreal"]).split(".")[0], "pose": ref("pose.png"),
            "pose_cote": ref("pose_cote.png"), "taille_cm": taille_fiche(d), "sexe": sexe_fiche(d)}
    # tests seulement (instance d'essai) : ce que sf_corps_dossier_essai.py doit faire après la main passée
    if os.environ.get("SOULFORGE_ESSAI_UNREAL"):
        args["essai"] = json.loads(os.environ["SOULFORGE_ESSAI_UNREAL"])
    f = os.path.join(tempfile.gettempdir(), "soulforge-corps-%d-%d.json" % (os.getpid(), int(maintenant_ms())))
    with open(f, "w", encoding="utf-8") as h:  # lancer.ps1 l'efface une fois lu
        h.write(en_json(args))
    with open(_fichier_lancement(), "w", encoding="utf-8") as h:
        h.write(str(maintenant_ms()))
    pid = _lancer(f, args)
    return {"lance": True, "pid": pid, "arguments": args, "suivi": suivi_de(d)}


def ram_libre_go():
    """RAM physique libre (Go), lue par Windows ; SOULFORGE_RAM_LIBRE_GO la remplace (essais)."""
    essai = os.environ.get("SOULFORGE_RAM_LIBRE_GO")
    if essai:
        return float(essai)
    try:
        import ctypes

        class Etat(ctypes.Structure):
            _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong), ("ullTotalPhys", ctypes.c_ulonglong),
                        ("ullAvailPhys", ctypes.c_ulonglong), ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                        ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong), ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]
        e = Etat()
        e.dwLength = ctypes.sizeof(Etat)
        ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(e))
        return e.ullAvailPhys / 1024.0 ** 3
    except Exception:  # noqa: BLE001 : hors Windows, on ne sait pas
        return None


def assembler_corps(prenom):
    """Assemble UNE FOIS le corps MetaHuman du personnage, comme Ani (Cast/Ani/Unpacked/Construit) : Blueprint avec BodyMesh,
    FaceMesh, grooms et tenue par défaut, dans <dossier Unreal du MHC>/Assembled, pièces communes dans /GrokCharacters/Common.
    Tout outil (CrazyThreads...) le prend ensuite tel quel. Mêmes refus qu'ouvrir_corps, plus la RAM (10 Go libres) ; Unreal se
    ferme seul à la fin (pas de main passée). Photos en pied au repos, fond neutre : corps/MetaHuman/assemblage/.
    { lance, pid, arguments }"""
    d = dossier_de(prenom)
    nom = os.path.basename(d)
    fc = os.path.join(d, "corps", "MetaHuman", "corps.json")
    c = lire_json(fc) if os.path.exists(fc) else None
    if not isinstance(c, dict) or not c.get("asset_unreal"):
        raise Refus("corps/MetaHuman/corps.json absent ou sans asset_unreal. / corps/MetaHuman/corps.json is missing or has no asset_unreal.", 409, "corpsAbsent")
    asset = str(c["asset_unreal"]).split(".")[0]
    fa = fichier_asset(asset)
    if not fa or not os.path.exists(fa):
        raise Refus("L’asset du corps est introuvable : %s. / The body asset is missing: %s." % (asset, asset), 409, "assetAbsent", {"a": asset})
    if unreal_ouvert():
        raise Refus("Unreal est déjà ouvert : ferme-le d’abord (un seul à la fois). / Unreal is already open: close it first (one at a time).", 409, "unrealDejaOuvert")
    if maintenant_ms() - _dernier_lancement() < DELAI_LANCEMENT:
        raise Refus("Unreal est en train de s’ouvrir. / Unreal is already starting.", 409, "lancementEnCours")
    ram = ram_libre_go()
    if ram is not None and ram < RAM_MIN_GO:
        raise Refus("RAM libre insuffisante : %.1f Go, il en faut %d. / Not enough free RAM: %.1f GB, %d needed." % (ram, RAM_MIN_GO, ram, RAM_MIN_GO),
                    409, "ramInsuffisante", {"ram": round(ram, 1)})
    captures = os.path.join(d, "corps", "MetaHuman", "assemblage")
    os.makedirs(captures, exist_ok=True)
    args = {"prenom": PRENOM_BASE.get(nom, nom), "asset_unreal": asset, "sortie": asset.rsplit("/", 1)[0] + "/" + DOSSIER_ASSEMBLE,
            "commun": COMMUN_ASSEMBLE, "qualite": "HIGH", "captures": captures.replace("\\", "/")}
    if isinstance(c.get("cheveux"), dict):  # teinte des cheveux (sf_assembler.teindre_cheveux) : un réassemblage la garde
        args["cheveux"] = c["cheveux"]
    f = os.path.join(tempfile.gettempdir(), "soulforge-assembler-%d-%d.json" % (os.getpid(), int(maintenant_ms())))
    with open(f, "w", encoding="utf-8") as h:  # lancer.ps1 l'efface une fois lu
        h.write(en_json(args))
    with open(_fichier_lancement(), "w", encoding="utf-8") as h:
        h.write(str(maintenant_ms()))
    pid = _lancer(f, args, assembler=True)
    return {"lance": True, "pid": pid, "arguments": args}


def suivi_corps(prenom):
    """{ suivi: { corps, controle, unreal } } : heures (ms) de corps.json et controle.png, Unreal ouvert ou non (la page surveille)."""
    d = dossier_de(prenom)
    s = suivi_de(d)
    s["unreal"] = unreal_ouvert()
    return {"suivi": s}


# ======================= La structure, décrite par le code =======================

def structure():
    """Ce qu'est un personnage, lu dans le code : fichiers, dossiers, sections, étapes, champs de la fiche, règles des stats,
    contenu de départ de chaque fichier. C'est la description en clair du standard vérifiable."""
    fiche = [{"numero": i, "titre": t, "a_quoi_ca_sert": b,
              "champs": [{"nom": c, "depart": v, "classe": classe_champ(c)} for c, v in cs]} for i, (t, b, cs) in enumerate(GABARIT_FICHE, 1)]
    return {
        "creation": "Tools/Characters/SoulForge/soulforge_lib.py (creer_personnage)",
        "controle": "Tools/Characters/SoulForge/soulforge_lib.py (structure disque, juge abandonné)",
        "fichiers_requis": FICHIERS_REQUIS,
        "dossiers_crees": DOSSIERS_CREES,
        "sections_statut": SECTIONS,
        "etapes_page": ETAPES,
        "etapes_validables": VALIDABLES,
        "fiche": {"sections_exigees": SECTIONS_FICHE, "sections": fiche, "champs_obligatoires": CHAMPS_OBLIGATOIRES,
                  "champs_facultatifs": CHAMPS_FACULTATIFS, "champs_renvoi": CHAMPS_RENVOI},
        "stats": {"attributs": ATTRIBUTS, "soft_cap": SOFT_CAP, "races": sorted(set(RACES.values())), "eveils": sorted(EVEILS),
                  "competences": COMPETENCES},
        "formats": {rel: (json.loads(fab("<Prénom>")) if rel.endswith(".json") else None) for rel, fab in FABRIQUES.items()},
        "controles": {s: "soulforge_lib._section_presence(%s)" % s for s in SECTIONS},
        "gabarit_d_accord": not controle_gabarit(),
    }


# ======================= Exécuter un geste (pour soulforge.py et module.js) =======================
FONCTIONS = {g["fonction"]: g for g in GESTES}


def tracer(fonction, origine, entree):
    f = os.environ.get("SOULFORGE_TRACE")
    if not f:
        return
    # le texte de la fiche et les données des stats : leur taille seulement (une ligne par geste)
    court = {k: ("<%d caractères>" % len(en_json(v)) if k in ("texte", "donnees") else v) for k, v in entree.items()}
    with open(f, "a", encoding="utf-8") as h:
        h.write("%s\t%s\t%s\t%s\n" % (datetime.datetime.now().isoformat(timespec="milliseconds"), fonction, origine, en_json(court)))


def executer(fonction, entree=None, origine="cli"):
    """Lance un geste par le nom de sa fonction avec un objet d'entrée. Rend (statut HTTP, objet) : { ok: true, ... } ou
    { ok: false, erreur, code, vars, statut }. La page (par module.js) et le bot (par soulforge.py) passent tous deux ici."""
    entree = entree if isinstance(entree, dict) else {}
    g = FONCTIONS.get(fonction)
    if not g:
        return 400, {"ok": False, "erreur": "geste inconnu : %s" % fonction, "code": "gesteInconnu", "vars": None, "statut": 400}
    tracer(fonction, origine, entree)
    try:
        r = globals()[fonction](**{k: entree.get(k) for k in g["entree"]})
        o = {"ok": True}
        o.update(r)
        return 200, js(o)
    except Refus as e:
        return e.statut, {"ok": False, "erreur": e.message, "code": e.code, "vars": e.vars, "statut": e.statut}
    except Exception as e:  # noqa: BLE001 : une erreur imprévue reste une réponse JSON
        return 500, {"ok": False, "erreur": "%s: %s" % (type(e).__name__, e), "code": None, "vars": None, "statut": 500}
