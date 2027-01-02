# -*- coding: utf-8 -*-
"""Tronc commun « entrée de catalogue ».

Une bibliothèque, les gestes partagés par les outils de production. Aucun type d'asset
n'est connu ici : un outil le déclare (cible, vérificateur, moteurs). Bibliothèque standard
seulement. La racine suit catalogue.js : GROK_CATALOGUE, sinon <GROK_DONNEES>/catalogue,
sinon <dépôt>/Catalog (ex-Catalogue, migration du 13 déc. 2026). Les archives sont <parent de la racine>/Archives/Catalogue.

Écritures : dossier caché puis renommage ; copie datée avant réécriture ; jamais
d'écrasement ; jamais de suppression. Un échec peut retirer seulement le dossier que
CET appel vient de créer (.en-cours-, .final-tmp-, essai vide) : c'est l'annulation
de la transaction, pas un effacement d'un article.

Trace : ENTREE_TRACE ou CRAZYTHREADS_TRACE, une ligne par geste
  heure \\t fonction \\t origine \\t entrée (les longues chaînes sont réduites à leur taille).
"""
import contextvars
import datetime
import json
import hashlib
import os
import re
import shutil
import sys
import unicodedata

_origine = contextvars.ContextVar("entree_origine", default="cli")
_ordre = contextvars.ContextVar("entree_ordre", default="")

GESTES = [
    {"fonction": "creer_brouillon", "commande": "creer", "route": "POST brouillons", "ecrit": True, "page": True,
     "entree": ["type", "nom", "entrees"]},
    {"fonction": "lister_brouillons", "commande": "brouillons", "route": "GET brouillons", "ecrit": False, "page": True,
     "entree": ["type"]},
    {"fonction": "etat", "commande": "etat", "route": "GET etat", "ecrit": False, "page": True, "entree": ["ref"]},
    {"fonction": "garder", "commande": "garder", "route": "POST garder", "ecrit": True, "page": True,
     "entree": ["ref", "essai"]},
    {"fonction": "jeter", "commande": "jeter", "route": "POST jeter", "ecrit": True, "page": True,
     "entree": ["ref", "raison"]},
    {"fonction": "refaire", "commande": "refaire", "route": "POST refaire", "ecrit": True, "page": True,
     "entree": ["ref", "consignes"]},
    {"fonction": "corriger", "commande": "corriger", "route": "POST corriger", "ecrit": True, "page": True,
     "entree": ["ref", "champs", "note"]},
    {"fonction": "entrer_au_catalogue", "commande": "entrer", "route": "POST entrer", "ecrit": True, "page": True,
     "entree": ["ref"]},
    {"fonction": "valider", "commande": "valider", "route": "POST valider", "ecrit": True, "page": False,
     "entree": ["ref", "version"]},
    {"fonction": "retirer_oui", "commande": "retirer", "route": "POST retirer", "ecrit": True, "page": False,
     "entree": ["ref"]},
    {"fonction": "noter_statut", "commande": "noter", "route": "POST noter", "ecrit": True, "page": False,
     "entree": ["ref", "statut", "note"]},
]

TYPES = {}
EXTENSIONS = {}


class Refus(Exception):
    def __init__(self, message, statut=400, code=None, vars=None):
        super().__init__(message)
        self.message, self.statut, self.code, self.vars = message, statut, code, vars


def _ici():
    return os.path.dirname(os.path.abspath(__file__))


def _engine():
    """Même règle que chemins.js : workshop.json, puis la racine déduite.

    Le programme peut vivre sous Outils/Workshop/ ou Tools/Workshop/Interface/ :
    on remonte jusqu'à trouver un dossier Catalog/ (disque Prophete).
    """
    programme = os.path.abspath(os.path.join(_ici(), ".."))

    def _remonter(depart):
        cur = depart
        for _ in range(8):
            if os.path.isdir(os.path.join(cur, "Catalog")):
                return cur
            parent = os.path.dirname(cur)
            if parent == cur:
                break
            cur = parent
        return os.path.abspath(os.path.join(programme, ".."))

    deduite = _remonter(programme)
    candidats = [os.environ.get("WORKSHOP_CONFIG") or "",
                 os.path.join(deduite, "Database", "Taches", "workshop.json"),
                 os.path.join(programme, "workshop.json")]
    for f in candidats:
        if not f or not os.path.isfile(f):
            continue
        try:
            with open(f, encoding="utf-8-sig") as h:
                cfg = json.load(h)
        except (OSError, ValueError):
            continue
        return os.path.abspath(os.path.join(deduite, cfg.get("racine") or "."))
    return deduite


def empreinte_valeur(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:24]


def empreinte_fichier(path):
    try:
        digest = hashlib.sha256()
        with open(path, "rb") as stream:
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(block)
        return digest.hexdigest()
    except FileNotFoundError:
        return None


def ecarts_entrees(previous, current):
    return sorted(k for k in previous.keys() | current.keys() if previous.get(k) != current.get(k))


def racine():
    cat = os.environ.get("GROK_CATALOGUE") or ""
    if cat:
        return os.path.abspath(cat)
    essai = os.environ.get("GROK_DONNEES") or ""
    if essai:
        return os.path.abspath(os.path.join(essai, "catalogue"))
    storage = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "Launcher", "Storage"))
    if storage not in sys.path:
        sys.path.insert(0, storage)
    from studio_emplacement import emplacement as _studio
    return _studio("Catalog")


def archives():
    return os.path.join(os.path.dirname(racine()), "Archives", "Catalogue")


def js(o):
    if isinstance(o, float) and o == int(o) and abs(o) < 1e21:
        return int(o)
    if isinstance(o, dict):
        return {k: js(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [js(v) for v in o]
    return o


def en_json(o, indent=None):
    return json.dumps(js(o), ensure_ascii=False, indent=indent)


def horodatage():
    return datetime.datetime.now().strftime("%Y-%m-%d_%H%M%S")


def jour():
    return datetime.datetime.now().strftime("%Y-%m-%d")


def maintenant():
    return datetime.datetime.now().isoformat(timespec="seconds")


def slug(s):
    s = unicodedata.normalize("NFD", str(s or ""))
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    s = s.lower()
    s = re.sub(r"[^a-z0-9]+", "_", s).strip("_")
    return s or "sans_nom"


def declarer(nom, cible, verificateur, moteurs, rayon=None, moteur_defaut=None, preparer=None):
    """Branche un type. cible est un chemin relatif au Catalogue, avec {paramètres}."""
    if not nom or not isinstance(cible, str) or not callable(verificateur):
        raise Refus("déclaration incomplète")
    moteurs = dict(moteurs or {})
    if not moteurs:
        raise Refus("aucun moteur déclaré")
    defaut = moteur_defaut or next(iter(moteurs))
    if defaut not in moteurs:
        raise Refus("moteur par défaut inconnu")
    TYPES[nom] = {
        "nom": nom, "cible": cible, "verificateur": verificateur, "moteurs": moteurs,
        "rayon": rayon, "moteur_defaut": defaut, "preparer": preparer,
    }
    return TYPES[nom]


def etendre(geste):
    """Un outil ajoute un geste (fonction déjà définie chez lui). geste['appel'] est l'appelable."""
    if any(g["fonction"] == geste["fonction"] for g in GESTES):
        return
    EXTENSIONS[geste["fonction"]] = geste["appel"]
    GESTES.append({k: v for k, v in geste.items() if k != "appel"})


def _type(nom):
    t = TYPES.get(nom or "")
    if not t:
        raise Refus("type inconnu : %s" % nom, code="typeInconnu")
    return t


def _dans(base, chemin):
    base = os.path.abspath(base)
    chemin = os.path.abspath(chemin)
    return chemin == base or chemin.startswith(base + os.sep)


def _module_verif(t):
    fn = t.get("verificateur")
    return sys.modules.get(getattr(fn, "__module__", "") or "")


def _resoudre_param(cle, val):
    s = str(val if val is not None else "").strip()
    if not s or "/" in s or "\\" in s or ".." in s or s.startswith("."):
        raise Refus("paramètre illégal : %s" % cle)
    if cle == "id":
        s = slug(s)
        if not re.match(r"^[a-z0-9_]+$", s):
            raise Refus("id illégal")
    return s


def _resoudre_cible(modele, params):
    def repl(m):
        cle = m.group(1)
        if cle not in params:
            raise Refus("paramètre manquant : %s" % cle)
        return _resoudre_param(cle, params[cle])
    relatif = re.sub(r"\{([A-Za-z0-9_]+)\}", repl, modele).replace("/", os.sep)
    if relatif.startswith(os.sep) or ".." in relatif.split(os.sep):
        raise Refus("cible illégale")
    return relatif


def _lire(dossier):
    p = os.path.join(dossier, "fiche.json")
    if not os.path.isfile(p):
        raise Refus("fiche introuvable", statut=404, code="introuvable")
    try:
        with open(p, encoding="utf-8-sig") as h:
            fiche = json.load(h)
    except (OSError, ValueError) as e:
        raise Refus("fiche illisible : %s" % e, statut=500)
    if not isinstance(fiche, dict):
        raise Refus("fiche illisible", statut=500)
    return fiche


def _qui():
    if _origine.get() in ("page", "tri"):
        return "Proprietaire"
    return os.environ.get("ENTREE_QUI") or "bot"


def _ligne(geste, note):
    ligne = {"date": maintenant(), "geste": geste, "par": _qui(), "origine": _origine.get(), "note": note or ""}
    ordre = _ordre.get()
    if ordre and geste in ("valider", "retirer_oui"):
        ligne["ordre"] = ordre
    return ligne


def _copie_fiche(dossier):
    src = os.path.join(dossier, "fiche.json")
    if not os.path.isfile(src):
        return None
    stamp = horodatage()
    dest = os.path.join(dossier, "fiche.%s.json" % stamp)
    n = 2
    while os.path.exists(dest):
        dest = os.path.join(dossier, "fiche.%s_%d.json" % (stamp, n))
        n += 1
    shutil.copy2(src, dest)
    return dest


def _ecrire(dossier, fiche, geste, note=""):
    os.makedirs(dossier, exist_ok=True)
    _copie_fiche(dossier)
    fiche = dict(fiche)
    hist = list(fiche.get("historique") or [])
    hist.append(_ligne(geste, note))
    fiche["historique"] = hist
    dest = os.path.join(dossier, "fiche.json")
    tmp = dest + ".en-cours-" + horodatage()
    with open(tmp, "w", encoding="utf-8", newline="\n") as h:
        h.write(en_json(fiche, indent=1))
    os.replace(tmp, dest)
    return fiche


def _ranger(chemin):
    """Renomme un fichier ou un dossier à côté, daté. Rien n'est supprimé."""
    dossier, nom = os.path.split(chemin)
    stamp = horodatage()
    dest = os.path.join(dossier, nom + "." + stamp)
    n = 2
    while os.path.exists(dest):
        dest = os.path.join(dossier, "%s.%s_%d" % (nom, stamp, n))
        n += 1
    os.rename(chemin, dest)
    return dest


def _retirer_si_a_nous(chemin):
    """Annule un dossier créé par cet appel (préfixe caché ou essai vide)."""
    if chemin and os.path.isdir(chemin):
        shutil.rmtree(chemin)


def _ouvrir(ref):
    if not ref or not isinstance(ref, str):
        raise Refus("ref manquante")
    dossier = os.path.abspath(ref)
    if not _dans(racine(), dossier):
        raise Refus("hors du catalogue", code="hors")
    fiche = _lire(dossier)
    return dossier, fiche


def _essais(dossier):
    base = os.path.join(dossier, "Essais")
    if not os.path.isdir(base):
        return []
    noms = []
    for n in os.listdir(base):
        if os.path.isdir(os.path.join(base, n)) and re.match(r"v\d+", n):
            noms.append(n)
    def cle(n):
        m = re.match(r"v(\d+)", n)
        return int(m.group(1)) if m else 0
    return sorted(noms, key=cle)


def _numero(noms):
    m = 0
    for n in noms:
        mm = re.match(r"v(\d+)", n)
        if mm:
            m = max(m, int(mm.group(1)))
    return m + 1


def _nom_essai(n, moteur):
    return "v%d - %s %s" % (n, moteur, jour())


def _moteur_de(consignes, t):
    nom = None
    if isinstance(consignes, str) and consignes.strip():
        nom = consignes.strip()
    elif isinstance(consignes, dict) and consignes.get("moteur"):
        nom = str(consignes.get("moteur"))
    nom = nom or t["moteur_defaut"]
    if nom not in t["moteurs"]:
        raise Refus("moteur inconnu : %s" % nom)
    return nom, t["moteurs"][nom]


def _poser_essai(dossier, moteur_nom, moteur, fiche, consignes):
    """Crée le dossier d'essai et lance le moteur. S'il refuse, le dossier créé ici est retiré."""
    noms = _essais(dossier)
    nom = _nom_essai(_numero(noms), moteur_nom)
    dest = os.path.join(dossier, "Essais", nom)
    os.makedirs(dest, exist_ok=False)
    try:
        moteur(dest, fiche, consignes)
    except Exception:
        _retirer_si_a_nous(dest)
        raise
    return nom


def _params_de(nom, entrees, champs):
    params = {}
    if isinstance(entrees, dict):
        for k, v in entrees.items():
            if isinstance(v, (str, int)) and k not in ("photo", "base64", "description"):
                params[k] = v
    if isinstance(champs, dict):
        for k in ("id", "prenom"):
            if champs.get(k):
                params[k] = champs[k]
    if "id" not in params:
        params["id"] = slug(nom)
    if "prenom" not in params and nom:
        params["prenom"] = str(nom).strip()
    return params


def _fiche_de_base(type_nom, nom, params):
    return {
        "id": params.get("id") or slug(nom),
        "nom": nom,
        "statut": "brouillon",
        "type_entree": type_nom,
        "version_retenue": "",
        "versions": {},
        "essai_garde": "",
        "fichiers": [],
        "vignette": "",
        "source": {"licence": ""},
        "historique": [],
        "entree_catalogue": False,
    }


def _fusion(base, champs):
    champs = dict(champs or {})
    source = champs.pop("source", None)
    for k, v in champs.items():
        if k == "historique":
            continue
        base[k] = v
    if isinstance(source, dict):
        src = dict(base.get("source") or {})
        src.update(source)
        base["source"] = src
    if "id" in champs:
        base["id"] = slug(champs["id"])
    return base


def _ecrire_sources(dossier, sources):
    if not sources:
        return []
    dest = os.path.join(dossier, "Sources", "references")
    os.makedirs(dest, exist_ok=True)
    noms = []
    for s in sources:
        nom = os.path.basename(str(s.get("nom") or "entree.bin"))
        if not nom or nom.startswith("."):
            continue
        chemin = os.path.join(dest, nom)
        if "texte" in s and s.get("octets") is None:
            with open(chemin, "w", encoding="utf-8", newline="\n") as h:
                h.write(s.get("texte") or "")
        else:
            data = s.get("octets") or b""
            with open(chemin, "wb") as h:
                h.write(data)
        noms.append(os.path.join("Sources", "references", nom).replace("\\", "/"))
    return noms


def _creer_un(t, item):
    nom = str(item.get("nom") or "").strip()
    if not nom:
        raise Refus("nom manquant")
    entrees = item.get("entrees") or {}
    champs = item.get("champs") or {}
    params = _params_de(nom, entrees, champs)
    params["id"] = slug(params.get("id") or nom)
    relatif = _resoudre_cible(t["cible"], params)
    parent = os.path.join(racine(), ".brouillons", os.path.dirname(relatif))
    ident = os.path.basename(relatif)
    n = 2
    while os.path.exists(os.path.join(parent, ident)):
        ident = slug(params["id"]) + "_%d" % n
        n += 1
    params["id"] = ident
    fiche = _fusion(_fiche_de_base(t["nom"], nom, params), champs)
    fiche["id"] = ident
    fiche["nom"] = nom
    for cle in re.findall(r"\{([A-Za-z0-9_]+)\}", t["cible"]):
        if cle in params and cle not in fiche:
            fiche[cle] = params[cle]
    moteur_nom, moteur = _moteur_de(item.get("moteur") or entrees.get("moteur"), t)
    cache = os.path.join(parent, ".en-cours-" + ident + "-" + horodatage())
    os.makedirs(cache, exist_ok=False)
    try:
        refs = _ecrire_sources(cache, item.get("sources") or [])
        if item.get("decoupe"):
            p = os.path.join(cache, "Sources", "references")
            os.makedirs(p, exist_ok=True)
            with open(os.path.join(p, "decoupe.png"), "wb") as h:
                h.write(item["decoupe"])
            refs.append("Sources/references/decoupe.png")
        fiche["fichiers"] = list(fiche.get("fichiers") or []) + [r for r in refs if r not in (fiche.get("fichiers") or [])]
        essai = _poser_essai(cache, moteur_nom, moteur, fiche, item.get("consignes"))
        fiche.setdefault("versions", {})[essai] = {"moteur": moteur_nom, "date": jour()}
        _ecrire(cache, fiche, "creer_brouillon", item.get("note") or "")
        final = os.path.join(parent, ident)
        os.rename(cache, final)
    except Exception:
        _retirer_si_a_nous(cache)
        raise
    return {"id": ident, "nom": nom, "ref": final, "chemin": final, "essai": essai, "statut": "brouillon"}


def creer_brouillon(type, nom, entrees):
    t = _type(type)
    entrees = entrees if isinstance(entrees, dict) else {}
    if t["preparer"]:
        items = t["preparer"](nom, entrees)
    else:
        items = [{"nom": nom, "entrees": entrees, "champs": {}, "params": entrees}]
    if not isinstance(items, list) or not items:
        raise Refus("rien à créer")
    crees = [_creer_un(t, it) for it in items]
    return {"crees": crees, "brouillons": crees, "n": len(crees)}


def _fouiller_brouillons(dossier, type_nom, out, prof):
    if prof > 6 or not os.path.isdir(dossier):
        return
    fiche_p = os.path.join(dossier, "fiche.json")
    if os.path.isfile(fiche_p):
        try:
            fiche = _lire(dossier)
        except Refus:
            return
        if fiche.get("statut") != "brouillon":
            return
        if type_nom and fiche.get("type_entree") != type_nom:
            return
        essais = _essais(dossier)
        def absolu(cle):
            rel = fiche.get(cle)
            if not isinstance(rel, str) or not rel:
                return None
            p = os.path.join(dossier, rel.replace("/", os.sep))
            return p if os.path.isfile(p) else None
        apercus = {}
        for n in essais:
            p = os.path.join(dossier, "Essais", n, "apercu.png")
            if os.path.isfile(p):
                apercus[n] = p
        source = fiche.get("source") if isinstance(fiche.get("source"), dict) else {}
        out.append({"id": fiche.get("id"), "nom": fiche.get("nom"), "ref": dossier, "chemin": dossier,
                    "statut": fiche.get("statut"), "type_entree": fiche.get("type_entree"),
                    "emplacement": fiche.get("emplacement"), "essai_garde": fiche.get("essai_garde") or "",
                    "description": fiche.get("description") or "", "tags": fiche.get("tags") or [],
                    "licence": source.get("licence") or "",
                    "essais": essais, "photo_chemin": absolu("photo_source"), "decoupe_chemin": absolu("decoupe"),
                    "apercus": apercus})
        return
    try:
        noms = os.listdir(dossier)
    except OSError:
        return
    for n in noms:
        if n.startswith("."):
            continue
        p = os.path.join(dossier, n)
        if os.path.isdir(p):
            _fouiller_brouillons(p, type_nom, out, prof + 1)


def lister_brouillons(type):
    out = []
    _fouiller_brouillons(os.path.join(racine(), ".brouillons"), type or "", out, 0)
    return {"brouillons": out}


def etat(ref):
    dossier, fiche = _ouvrir(ref)
    r = {"ref": dossier, "chemin": dossier, "fiche": fiche, "essais": _essais(dossier),
         "statut": fiche.get("statut"), "essai_garde": fiche.get("essai_garde") or ""}
    t = TYPES.get(fiche.get("type_entree") or "")
    if t:
        try:
            r["controle"] = t["verificateur"](dossier)
        except Exception as e:  # le contrôle ne doit pas empêcher de lire l'état
            r["controle"] = {"ok_entree": False, "ok_metahuman": False, "bloquants": [str(e)], "avertissements": [], "code": 2}
    return r


def garder(ref, essai):
    dossier, fiche = _ouvrir(ref)
    noms = _essais(dossier)
    if not noms:
        raise Refus("aucun essai")
    choix = essai or (noms[-1] if len(noms) == 1 else "")
    if not choix:
        raise Refus("plusieurs essais : préciser lequel garder")
    if choix not in noms:
        raise Refus("essai introuvable : %s" % choix)
    fiche["essai_garde"] = choix
    _ecrire(dossier, fiche, "garder", choix)
    return {"ref": dossier, "essai_garde": choix}


def jeter(ref, raison):
    dossier, fiche = _ouvrir(ref)
    if fiche.get("statut") != "brouillon":
        raise Refus("jeter ne s'applique qu'à un brouillon")
    if ".brouillons" not in os.path.abspath(dossier).split(os.sep):
        raise Refus("jeter ne s'applique qu'à un brouillon")
    _ecrire(dossier, fiche, "jeter", raison or "")
    rel = os.path.relpath(dossier, os.path.join(racine(), ".brouillons"))
    dest_parent = os.path.join(archives(), "Brouillons", os.path.dirname(rel))
    os.makedirs(dest_parent, exist_ok=True)
    dest = os.path.join(dest_parent, os.path.basename(dossier) + "_" + horodatage())
    n = 2
    while os.path.exists(dest):
        dest = os.path.join(dest_parent, os.path.basename(dossier) + "_" + horodatage() + "_%d" % n)
        n += 1
    shutil.move(dossier, dest)
    return {"ref": dossier, "archive": dest, "chemin_archive": dest, "raison": raison or ""}


def _type_de_fiche(fiche):
    return _type(fiche.get("type_entree") or "")


def refaire(ref, consignes):
    dossier, fiche = _ouvrir(ref)
    t = _type_de_fiche(fiche)
    moteur_nom, moteur = _moteur_de(consignes, t)
    essai = _poser_essai(dossier, moteur_nom, moteur, fiche, consignes)
    fiche.setdefault("versions", {})[essai] = {"moteur": moteur_nom, "date": jour()}
    _ecrire(dossier, fiche, "refaire", essai if isinstance(essai, str) else "")
    return {"ref": dossier, "essai": essai, "essais": _essais(dossier)}


def _appliquer_champs(fiche, champs):
    if not isinstance(champs, dict):
        raise Refus("champs : un objet est attendu")
    if "licence" in champs:
        src = fiche.get("source")
        if not isinstance(src, dict):
            src = {}
        src["licence"] = champs["licence"]
        fiche["source"] = src
    for k, v in champs.items():
        if k == "licence":
            continue
        if k == "source" and isinstance(v, dict):
            src = fiche.get("source")
            if not isinstance(src, dict):
                src = {}
            src.update(v)
            fiche["source"] = src
        elif k == "tags" and isinstance(v, str):
            fiche["tags"] = [x.strip() for x in v.split(",") if x.strip()]
        elif k == "historique":
            continue
        else:
            fiche[k] = v
    return fiche


def corriger(ref, champs, note):
    dossier, fiche = _ouvrir(ref)
    etait = fiche.get("statut")
    _appliquer_champs(fiche, champs or {})
    if etait == "retenu":
        fiche["statut"] = "a-valider"
        fiche["version_retenue"] = ""
    _ecrire(dossier, fiche, "corriger", note or "")
    t = TYPES.get(fiche.get("type_entree") or "")
    controle = t["verificateur"](dossier) if t else None
    return {"ref": dossier, "fiche": _lire(dossier), "controle": controle}


def _essai_a_verser(fiche, dossier):
    noms = _essais(dossier)
    if not noms:
        raise Refus("aucun essai à verser")
    garde = fiche.get("essai_garde") or ""
    if garde:
        if garde not in noms:
            raise Refus("essai gardé introuvable : %s" % garde)
        return garde
    return noms[-1]


def entrer_au_catalogue(ref):
    dossier, fiche = _ouvrir(ref)
    t = _type_de_fiche(fiche)
    controle = t["verificateur"](dossier)
    if not controle.get("ok_entree"):
        raisons = controle.get("bloquants") or ["refus du vérificateur"]
        raise Refus("entrée refusée : " + " ; ".join(raisons), code="bloque")
    pieces = fiche.get("pieces")
    if isinstance(pieces, list) and len(pieces) >= 2 and all(isinstance(p, dict) for p in pieces):
        # METHODE 1.3, sur une fiche de tenue seulement. Un article seul n'a pas « pieces ».
        mod = _module_verif(t)
        fn = getattr(mod, "controler_tenue", None) if mod else None
        if fn:
            verdict = fn(pieces)
            if not verdict.get("ok"):
                raise Refus("tenue refusée : " + " ; ".join(verdict.get("bloquants") or ["refus"]))
    params = _params_de(fiche.get("nom") or "", {}, fiche)
    params["id"] = fiche.get("id") or params["id"]
    if fiche.get("prenom"):
        params["prenom"] = fiche["prenom"]
    relatif = _resoudre_cible(t["cible"], params)
    cible = os.path.join(racine(), relatif)
    choix = _essai_a_verser(fiche, dossier)
    src = os.path.join(dossier, "Essais", choix)
    if os.path.isdir(cible):
        ancienne = _lire(cible)
        version_retenue = ancienne.get("version_retenue") or ""
        versions = dict(ancienne.get("versions") or {})
        moteur_nom = (fiche.get("versions") or {}).get(choix, {}).get("moteur") or t["moteur_defaut"]
        nom = _nom_essai(_numero(_essais(cible)), moteur_nom)
        dest = os.path.join(cible, "Essais", nom)
        shutil.copytree(src, dest)
        versions[nom] = {"moteur": moteur_nom, "date": jour()}
        nouvelle = dict(fiche)
        nouvelle["statut"] = "a-valider"
        nouvelle["version_retenue"] = version_retenue
        nouvelle["versions"] = versions
        nouvelle["entree_catalogue"] = True
        nouvelle["historique"] = list(ancienne.get("historique") or [])
        _ecrire(cible, nouvelle, "entrer_au_catalogue", nom)
        essai = nom
    else:
        cache = cible + ".en-cours-" + horodatage()
        os.makedirs(os.path.dirname(cible), exist_ok=True)
        try:
            moteur_nom = (fiche.get("versions") or {}).get(choix, {}).get("moteur") or t["moteur_defaut"]
            nom = _nom_essai(1, moteur_nom)
            os.makedirs(os.path.join(cache, "Essais"), exist_ok=True)
            shutil.copytree(src, os.path.join(cache, "Essais", nom))
            # les références suivent l'article, le brouillon les garde aussi
            src_ref = os.path.join(dossier, "Sources")
            if os.path.isdir(src_ref):
                shutil.copytree(src_ref, os.path.join(cache, "Sources"))
            nouvelle = dict(fiche)
            nouvelle["statut"] = "a-valider"
            nouvelle["version_retenue"] = fiche.get("version_retenue") or ""
            nouvelle["versions"] = {nom: {"moteur": moteur_nom, "date": jour()}}
            nouvelle["entree_catalogue"] = True
            nouvelle["historique"] = list(fiche.get("historique") or [])
            _ecrire(cache, nouvelle, "entrer_au_catalogue", nom)
            os.rename(cache, cible)
        except Exception:
            _retirer_si_a_nous(cache)
            raise
        essai = nom
    return {"ref": dossier, "chemin": cible, "article": cible, "essai": essai, "statut": "a-valider",
            "brouillon": dossier}


def _exiger_proprietaire():
    if _origine.get() in ("page", "tri"):
        return
    if _ordre.get():
        return
    raise Refus("valider et retirer le oui sont à Proprietaire seul : --ordre-de-proprietaire requis", code="proprietaire")


def _choisir_version(fiche, dossier, version):
    noms = _essais(dossier)
    choix = version or fiche.get("essai_garde") or ""
    if not choix:
        if not noms:
            raise Refus("aucune version")
        choix = noms[-1]
    if choix not in noms:
        raise Refus("version introuvable : %s" % choix)
    return choix


def valider(ref, version):
    _exiger_proprietaire()
    dossier, fiche = _ouvrir(ref)
    if not fiche.get("entree_catalogue"):
        raise Refus("seul un article entré au catalogue se valide")
    if ".brouillons" in os.path.abspath(dossier).split(os.sep):
        raise Refus("un brouillon se valide après être entré au catalogue")
    choix = _choisir_version(fiche, dossier, version)
    src = os.path.join(dossier, "Essais", choix)
    tmp = os.path.join(dossier, ".final-tmp-" + horodatage())
    final = os.path.join(dossier, "Final")
    shutil.copytree(src, tmp)
    try:
        if os.path.isdir(final):
            _ranger(final)
        os.rename(tmp, final)
        fiche["statut"] = "retenu"
        fiche["version_retenue"] = choix
        _ecrire(dossier, fiche, "valider", choix)
    except Exception:
        _retirer_si_a_nous(tmp)
        raise
    return {"ref": dossier, "statut": "retenu", "version_retenue": choix, "final": final}


def retirer_oui(ref):
    _exiger_proprietaire()
    dossier, fiche = _ouvrir(ref)
    if not fiche.get("entree_catalogue") and fiche.get("statut") != "retenu":
        raise Refus("rien à retirer")
    final = os.path.join(dossier, "Final")
    deplace = None
    if os.path.isdir(final):
        deplace = _ranger(final)
    try:
        fiche["statut"] = "a-valider"
        fiche["version_retenue"] = ""
        _ecrire(dossier, fiche, "retirer_oui", "")
    except Exception:
        if deplace and not os.path.isdir(final):
            os.rename(deplace, final)
        raise
    return {"ref": dossier, "statut": "a-valider", "version_retenue": ""}


def noter_statut(ref, statut, note):
    dossier, fiche = _ouvrir(ref)
    t = TYPES.get(fiche.get("type_entree") or "")
    if t:
        mod = _module_verif(t)
        permis = getattr(mod, "STATUTS", None) if mod else None
        if permis is not None and statut not in permis:
            raise Refus("statut inconnu : %s" % statut)
    elif not statut:
        raise Refus("statut manquant")
    fiche["statut"] = statut
    _ecrire(dossier, fiche, "noter_statut", note or "")
    return {"ref": dossier, "statut": statut}


def _fonctions():
    return {g["fonction"]: g for g in GESTES}


_MASQUES = {"decoupe", "photo", "base64", "image"}


def _court(o, cle=None):
    if isinstance(o, str) and (cle in _MASQUES or len(o) > 500):
        if cle in _MASQUES or len(o) > 500:
            return "<%d caractères>" % len(o)
    if isinstance(o, dict):
        return {k: _court(v, k) for k, v in o.items()}
    if isinstance(o, list):
        return [_court(v, cle) for v in o]
    return o


def tracer(fonction, origine, entree):
    vus = []
    for cle in ("ENTREE_TRACE", "CRAZYTHREADS_TRACE"):
        f = os.environ.get(cle) or ""
        if f and f not in vus:
            vus.append(f)
    if not vus:
        return
    ligne = "%s\t%s\t%s\t%s\n" % (datetime.datetime.now().isoformat(timespec="milliseconds"), fonction, origine, en_json(_court(entree or {})))
    for f in vus:
        dossier = os.path.dirname(f)
        if dossier:
            os.makedirs(dossier, exist_ok=True)
        with open(f, "a", encoding="utf-8") as h:
            h.write(ligne)


def executer(fonction, entree=None, origine="cli", ordre=""):
    entree = entree if isinstance(entree, dict) else {}
    if origine not in ("page", "cli", "tri"):
        return 400, {"ok": False, "erreur": "origine inconnue : %s" % origine, "code": "origine", "vars": None, "statut": 400}
    g = _fonctions().get(fonction)
    if not g:
        return 400, {"ok": False, "erreur": "geste inconnu : %s" % fonction, "code": "gesteInconnu", "vars": None, "statut": 400}
    tok_o = _origine.set(origine)
    tok_r = _ordre.set(ordre or "")
    tracer(fonction, origine, entree)
    try:
        fn = EXTENSIONS.get(fonction) or globals().get(fonction)
        if not callable(fn):
            raise Refus("geste sans fonction : %s" % fonction)
        r = fn(**{k: entree.get(k) for k in g["entree"]})
        o = {"ok": True}
        if isinstance(r, dict):
            o.update(r)
        return 200, js(o)
    except Refus as e:
        return e.statut, {"ok": False, "erreur": e.message, "code": e.code, "vars": e.vars, "statut": e.statut}
    except Exception as e:
        return 500, {"ok": False, "erreur": "%s: %s" % (type(e).__name__, e), "code": None, "vars": None, "statut": 500}
    finally:
        _origine.reset(tok_o)
        _ordre.reset(tok_r)
