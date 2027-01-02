# -*- coding: utf-8 -*-
"""Tests du tronc. Bibliothèque standard. Copie temporaire : <tmp>/catalogue, archives à côté.

Le faux type « essai_voix » vit dans le test, pas dans le tronc. Le tronc ne contient
ni « vetement » ni « voix ».
"""
from pathlib import Path as _RootPath
from runpy import run_path as _load_studio
_load_studio(str(_RootPath(__file__).resolve().parents[3] / "Launcher/Storage/studio_temp.py"))["redirect"]()
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
ICI = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.path.abspath(os.path.join(ICI, "..", "..", ".."))
TRONC = os.path.join(ICI, "entree_catalogue.py")
if ICI not in sys.path:
    sys.path.insert(0, ICI)
import entree_catalogue as E  # noqa: E402


def _moteur(dest, fiche, consignes=None):
    with open(os.path.join(dest, "note.txt"), "w", encoding="utf-8", newline="\n") as h:
        h.write("note")


def _moteur_casse(dest, fiche, consignes=None):
    raise E.Refus("moteur cassé")


def _verif_ok(dossier):
    return {"ok_entree": True, "ok_metahuman": False, "bloquants": [], "avertissements": [], "code": 1}


def _verif_bloque(dossier):
    return {"ok_entree": False, "ok_metahuman": False, "bloquants": ["licence absente"], "avertissements": [], "code": 2}


def _compte(cat):
    n = 0
    bases = [cat, os.path.join(os.path.dirname(cat), "Archives")]
    for base in bases:
        if not os.path.isdir(base):
            continue
        for rac, dirs, fichiers in os.walk(base):
            n += len(fichiers)
    return n


def _env(extra):
    e = os.environ.copy()
    e.pop("GROK_CATALOGUE", None)
    e.pop("GROK_DONNEES", None)
    e["PYTHONDONTWRITEBYTECODE"] = "1"
    for k, v in extra.items():
        if v is None:
            e.pop(k, None)
        else:
            e[k] = v
    return e


class TestSource(unittest.TestCase):
    def test_pas_de_vetement_ni_voix(self):
        src = open(TRONC, encoding="utf-8").read()
        self.assertNotIn("vetement", src)
        self.assertNotIn("voix", src)


class TestRacine(unittest.TestCase):
    def test_parite_node(self):
        cas = [
            ({}, "rien"),
            ({"GROK_CATALOGUE": ""}, "catalogue vide"),
            ({"GROK_CATALOGUE": os.path.join(tempfile.gettempdir(), "lot5a-parite-cat")}, "GROK_CATALOGUE"),
            ({"GROK_DONNEES": os.path.join(tempfile.gettempdir(), "lot5a-parite-donnees")}, "GROK_DONNEES"),
        ]
        code = "import sys; sys.path.insert(0, %r); import entree_catalogue as E; sys.stdout.write(E.racine())" % ICI
        node = "process.stdout.write(require('./Tools/Workshop/Core/catalogue.js').racine())"
        for extra, nom in cas:
            e = _env(extra)
            py = subprocess.run([sys.executable, "-B", "-c", code], cwd=ENGINE, env=e, capture_output=True, text=True, encoding="utf-8")
            js = subprocess.run(["node", "-e", node], cwd=ENGINE, env=e, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(py.returncode, 0, py.stderr)
            self.assertEqual(js.returncode, 0, js.stderr)
            self.assertEqual(os.path.normcase(py.stdout.strip()), os.path.normcase(js.stdout.strip()), nom)
            if nom == "GROK_DONNEES":
                self.assertTrue(py.stdout.strip().lower().endswith(os.path.join("catalogue").lower()) or py.stdout.strip().replace("/", "\\").lower().endswith("\\catalogue"))

    def test_archives_a_cote(self):
        base = tempfile.mkdtemp(prefix="lot5a-arch-")
        cat = os.path.join(base, "catalogue")
        os.makedirs(cat)
        ancien = os.environ.get("GROK_CATALOGUE")
        os.environ["GROK_CATALOGUE"] = cat
        try:
            self.assertEqual(os.path.normcase(E.racine()), os.path.normcase(os.path.abspath(cat)))
            self.assertEqual(os.path.normcase(E.archives()), os.path.normcase(os.path.join(base, "Archives", "Catalogue")))
        finally:
            if ancien is None:
                os.environ.pop("GROK_CATALOGUE", None)
            else:
                os.environ["GROK_CATALOGUE"] = ancien
            shutil.rmtree(base, ignore_errors=True)


class TestCycle(unittest.TestCase):
    def setUp(self):
        self.base = tempfile.mkdtemp(prefix="lot5a-tronc-")
        self.cat = os.path.join(self.base, "catalogue")
        os.makedirs(self.cat)
        self._cat = os.environ.get("GROK_CATALOGUE")
        self._trace = os.environ.get("ENTREE_TRACE")
        os.environ["GROK_CATALOGUE"] = self.cat
        os.environ["ENTREE_TRACE"] = os.path.join(self.base, "trace.txt")
        E.declarer("essai_voix", "Personnages/{prenom}/voix", _verif_ok,
                   {"simule": _moteur, "casse": _moteur_casse}, moteur_defaut="simule")
        E.declarer("essai_bloque", "Divers/{id}", _verif_bloque, {"simule": _moteur}, moteur_defaut="simule")

    def tearDown(self):
        if self._cat is None:
            os.environ.pop("GROK_CATALOGUE", None)
        else:
            os.environ["GROK_CATALOGUE"] = self._cat
        if self._trace is None:
            os.environ.pop("ENTREE_TRACE", None)
        else:
            os.environ["ENTREE_TRACE"] = self._trace
        shutil.rmtree(self.base, ignore_errors=True)

    def test_voix_dans_personnages(self):
        avant = _compte(self.cat)
        st, o = E.executer("creer_brouillon", {"type": "essai_voix", "nom": "Greta", "entrees": {}}, "cli")
        self.assertEqual(st, 200, o)
        ref = o["crees"][0]["ref"]
        self.assertIn(os.path.join(".brouillons", "Personnages", "Greta", "voix"), ref)

        st, o = E.executer("entrer_au_catalogue", {"ref": ref}, "cli")
        self.assertTrue(o["ok"], o)
        article = o["article"]
        self.assertTrue(article.endswith(os.path.join("Personnages", "Greta", "voix")))
        self.assertTrue(os.path.isdir(ref), "le brouillon reste")

        fiche_p = os.path.join(article, "fiche.json")
        avant_octets = open(fiche_p, "rb").read()
        st, refuse = E.executer("valider", {"ref": article, "version": ""}, "cli", "")
        self.assertFalse(refuse["ok"])
        self.assertIn("--ordre-de-proprietaire", refuse["erreur"])
        st, refuse2 = E.executer("retirer_oui", {"ref": article}, "cli", "")
        self.assertFalse(refuse2["ok"])
        self.assertEqual(open(fiche_p, "rb").read(), avant_octets)

        st, o = E.executer("refaire", {"ref": ref, "consignes": ""}, "cli")
        self.assertTrue(o["ok"], o)
        st, o = E.executer("entrer_au_catalogue", {"ref": ref}, "cli")
        self.assertTrue(o["ok"], o)
        essais = [n for n in os.listdir(os.path.join(article, "Essais")) if n.startswith("v")]
        self.assertEqual(len(essais), 2)
        self.assertTrue(any(n.startswith("fiche.") and n.endswith(".json") for n in os.listdir(article)))

        st, o = E.executer("valider", {"ref": article, "version": ""}, "cli", "oui Proprietaire")
        self.assertTrue(o["ok"], o)
        self.assertEqual(o["statut"], "retenu")
        self.assertTrue(os.path.isdir(os.path.join(article, "Final")))
        fiche = json.loads(open(fiche_p, encoding="utf-8").read())
        self.assertEqual(fiche["historique"][-1]["ordre"], "oui Proprietaire")
        self.assertEqual(fiche["historique"][-1]["geste"], "valider")

        st, o = E.executer("retirer_oui", {"ref": article}, "page", "")
        self.assertTrue(o["ok"], o)
        self.assertEqual(o["statut"], "a-valider")
        self.assertEqual(o["version_retenue"], "")
        self.assertFalse(os.path.isdir(os.path.join(article, "Final")))
        self.assertTrue(any(n.startswith("Final.") for n in os.listdir(article)))
        self.assertGreaterEqual(_compte(self.cat), avant)

        st, autre = E.executer("creer_brouillon", {"type": "essai_voix", "nom": "Ada", "entrees": {}}, "cli")
        self.assertTrue(autre["ok"], autre)
        ada = autre["crees"][0]["ref"]
        avant2 = _compte(self.cat)
        st, jet = E.executer("jeter", {"ref": ada, "raison": "non"}, "cli")
        self.assertTrue(jet["ok"], jet)
        self.assertFalse(os.path.isdir(ada))
        self.assertTrue(os.path.isdir(jet["archive"]))
        self.assertTrue(os.path.isdir(article))
        self.assertGreaterEqual(_compte(self.cat), avant2)

        lignes = open(os.environ["ENTREE_TRACE"], encoding="utf-8").read().strip().splitlines()
        self.assertTrue(any("\tvalider\tcli\t" in x for x in lignes))
        self.assertTrue(any("\tretirer_oui\tpage\t" in x for x in lignes))

    def test_moteur_casse_ne_laisse_rien(self):
        st, o = E.executer("creer_brouillon", {"type": "essai_voix", "nom": "Nora", "entrees": {"moteur": "casse"}}, "cli")
        self.assertFalse(o["ok"])
        self.assertIn("moteur cassé", o["erreur"])
        for rac, dirs, fichiers in os.walk(self.cat):
            for n in dirs:
                self.assertFalse(n.startswith(".en-cours"), n)

    def test_tenue_deux_hauts_refusee(self):
        sys.path.insert(0, os.path.abspath(os.path.join(ICI, "..", "..", "..", "Launcher", "Storage")))
        from studio_emplacement import emplacement as _studio
        garde = os.path.abspath(os.path.join(_studio("Catalog"), "Characters", "Wardrobe"))
        if garde not in sys.path:
            sys.path.insert(0, garde)
        import verifier_vetement as verif
        E.declarer("tenue_essai", "Divers/{id}", verif.controler, {"simule": _moteur}, moteur_defaut="simule")
        st, o = E.executer("creer_brouillon", {"type": "tenue_essai", "nom": "Base", "entrees": {}}, "cli")
        self.assertEqual(st, 200, o)
        ref = o["crees"][0]["ref"]
        st, o = E.executer("corriger", {"ref": ref, "champs": {
            "rayon": "vetements", "emplacement": "Haut", "couvre": [], "genre": "femme",
            "etat": "a_adapter", "prix": 0, "poids": 0, "cases": 0, "fichiers": [],
            "licence": "maison", "couche": 1,
            "pieces": [
                {"id": "tshirt", "emplacement": "Haut", "couche": 1},
                {"id": "debardeur", "emplacement": "Haut", "couche": 1},
            ],
        }, "note": ""}, "cli")
        self.assertTrue(o["ok"], o)
        st, o = E.executer("entrer_au_catalogue", {"ref": ref}, "cli")
        self.assertFalse(o["ok"], o)
        self.assertIn("tenue refusée", o["erreur"])
        self.assertIn("Haut", o["erreur"])

    def test_noter_statut(self):
        st, o = E.executer("creer_brouillon", {"type": "essai_voix", "nom": "Nora", "entrees": {}}, "cli")
        self.assertEqual(st, 200, o)
        ref = o["crees"][0]["ref"]
        st, o = E.executer("noter_statut", {"ref": ref, "statut": "a-corriger", "note": "pli"}, "tri")
        self.assertTrue(o["ok"], o)
        self.assertEqual(o["statut"], "a-corriger")
        fiche = json.loads(open(os.path.join(ref, "fiche.json"), encoding="utf-8-sig").read())
        self.assertEqual(fiche["statut"], "a-corriger")
        trace = open(os.environ["ENTREE_TRACE"], encoding="utf-8").read()
        self.assertIn("\tnoter_statut\ttri\t", trace)

    def test_entree_refusee_meme_raison(self):
        st, o = E.executer("creer_brouillon", {"type": "essai_bloque", "nom": "Chose", "entrees": {}}, "cli")
        ref = o["crees"][0]["ref"]
        st, o = E.executer("entrer_au_catalogue", {"ref": ref}, "cli")
        self.assertFalse(o["ok"])
        self.assertEqual(o["erreur"], "entrée refusée : licence absente")


if __name__ == "__main__":
    unittest.main(verbosity=2)
