# -*- coding: utf-8 -*-
"""Tests du vérificateur de garde-robe. Bibliothèque standard. Ne modifie aucun article.

Les trois articles sont copiés par le test, en lecture seule, dans un dossier
temporaire unique, puis ce dossier est supprimé. Fabriques\\articles.json est lu sur place.
"""
import json
import os
import shutil
import stat
import struct
import subprocess
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
ICI = os.path.dirname(os.path.abspath(__file__))
GARDE = os.path.abspath(os.path.join(ICI, "..", "..", "..", "Catalog", "Characters", "Wardrobe"))
if GARDE not in sys.path:
    sys.path.insert(0, GARDE)
import verifier_vetement as V  # noqa: E402

VERIF = os.path.join(GARDE, "verifier_vetement.py")
FABRIQUES = os.path.join(GARDE, "Garments", "Fabriques", "articles.json")
ARTICLES = ("blouson_cuir_noir_use", "blouson_cuir_noir_long", "tshirt_noir_use")
PY = sys.executable


def _rendre_ecriture(func, chemin, exc):
    os.chmod(chemin, stat.S_IWRITE)
    func(chemin)


def _copier_articles():
    """Copie les trois articles (fiche, vignette, fichiers listés) en lecture seule."""
    dest = tempfile.mkdtemp(prefix="lot5b-copies-")
    source = os.path.join(GARDE, "Garments")
    for nom in ARTICLES:
        src = os.path.join(source, nom)
        dst = os.path.join(dest, nom)
        os.makedirs(dst, exist_ok=True)
        with open(os.path.join(src, "fiche.json"), encoding="utf-8-sig") as h:
            fiche = json.load(h)
        shutil.copy2(os.path.join(src, "fiche.json"), os.path.join(dst, "fiche.json"))
        vignette = fiche.get("vignette") or "folder.jpg"
        if isinstance(vignette, str) and vignette and not os.path.isabs(vignette):
            origine = os.path.join(src, vignette.replace("/", os.sep))
            if os.path.isfile(origine):
                cible = os.path.join(dst, vignette.replace("/", os.sep))
                os.makedirs(os.path.dirname(cible), exist_ok=True)
                shutil.copy2(origine, cible)
        for rel in fiche.get("fichiers") or []:
            if not isinstance(rel, str) or os.path.isabs(rel):
                continue
            origine = os.path.join(src, rel.replace("/", os.sep))
            if not os.path.isfile(origine):
                continue
            cible = os.path.join(dst, rel.replace("/", os.sep))
            os.makedirs(os.path.dirname(cible), exist_ok=True)
            shutil.copy2(origine, cible)
        for racine, _, fichiers in os.walk(dst):
            for nom_f in fichiers:
                os.chmod(os.path.join(racine, nom_f), stat.S_IREAD)
    return dest


def _cli(args):
    return subprocess.run([PY, "-B", "-X", "utf8", VERIF, *args], capture_output=True, text=True, encoding="utf-8")


def _fiche_ok():
    return {
        "id": "piece_ok", "nom": "Pièce", "rayon": "vetements", "emplacement": "Haut",
        "couvre": [], "genre": "unisexe", "etat": "pret", "statut": "retenu",
        "prix": 0, "poids": 0, "cases": 0, "fichiers": [], "vignette": "folder.jpg",
        "version_retenue": "v1", "source": {"licence": "maison"},
        "ue": {"garde_robe": "/Game/Vetements/Piece", "asset": "/Game/Vetements/Piece_Asset"},
    }


class TestFiche(unittest.TestCase):
    def test_code_0_quand_tout_est_la(self):
        d = tempfile.mkdtemp(prefix="lot5a-verif-")
        try:
            os.makedirs(os.path.join(d, "Essais", "v1"))
            os.makedirs(os.path.join(d, "Final"))
            with open(os.path.join(d, "folder.jpg"), "wb") as h:
                h.write(b"jpg")
            with open(os.path.join(d, "fiche.json"), "w", encoding="utf-8") as h:
                json.dump(_fiche_ok(), h)
            r = V.controler(d)
            self.assertEqual(r["code"], 0, r)
            self.assertTrue(r["ok_entree"] and r["ok_metahuman"])
            self.assertEqual(r["bloquants"], [])
            self.assertEqual(r["avertissements"], [])
        finally:
            shutil.rmtree(d, ignore_errors=True)

    def test_licence_et_statut_bloquent(self):
        fiche = _fiche_ok()
        fiche["source"] = {"licence": ""}
        fiche["statut"] = ""
        r = V.controler_fiche(fiche, None)
        self.assertIn("licence absente", r["bloquants"])
        self.assertIn("statut manquant", r["bloquants"])
        self.assertEqual(r["code"], 2)
        self.assertFalse(r["ok_entree"])

    def test_statut_absent(self):
        fiche = _fiche_ok()
        del fiche["statut"]
        r = V.controler_fiche(fiche, None)
        self.assertIn("statut manquant", r["bloquants"])

    def test_chemin_ue_mal_forme(self):
        fiche = _fiche_ok()
        fiche["etat"] = "a_importer"
        fiche["ue"] = {"garde_robe": "/Game/mauvais chemin", "asset": ""}
        r = V.controler_fiche(fiche, None)
        self.assertTrue(r["ok_entree"], r)
        self.assertTrue(any("pas un chemin Unreal" in a for a in r["avertissements"]))
        fiche["etat"] = "pret"
        r2 = V.controler_fiche(fiche, None)
        self.assertFalse(r2["ok_entree"])
        self.assertTrue(any("n'est pas un chemin Unreal" in b for b in r2["bloquants"]))

    def test_prix_pas_un_nombre(self):
        fiche = _fiche_ok()
        fiche["prix"] = "cher"
        r = V.controler_fiche(fiche, None)
        self.assertTrue(any(b.startswith("prix") for b in r["bloquants"]))

    def test_vignette_vide_avertit(self):
        fiche = _fiche_ok()
        fiche["etat"] = "a_importer"
        fiche["statut"] = "a-valider"
        fiche["version_retenue"] = ""
        fiche["vignette"] = ""
        r = V.controler_fiche(fiche, None)
        self.assertTrue(r["ok_entree"], r)
        self.assertIn("vignette vide", r["avertissements"])
        self.assertEqual(r["code"], 1)

    def test_cli_tous_refuse(self):
        r = _cli(["--tous"])
        self.assertEqual(r.returncode, 2)
        self.assertIn("pas de --tous", r.stderr)

    def test_cli_json_licence(self):
        d = tempfile.mkdtemp(prefix="lot5a-verif-")
        try:
            fiche = _fiche_ok()
            fiche["source"] = {"licence": "  "}
            fiche["etat"] = "a_importer"
            fiche["statut"] = "brouillon"
            fiche["version_retenue"] = ""
            with open(os.path.join(d, "fiche.json"), "w", encoding="utf-8") as h:
                json.dump(fiche, h)
            r = _cli([d, "--json"])
            self.assertEqual(r.returncode, 2, r.stderr)
            o = json.loads(r.stdout)
            self.assertIn("licence absente", o["bloquants"])
        finally:
            shutil.rmtree(d, ignore_errors=True)


class TestArticlesExistants(unittest.TestCase):
    def test_copies_honnetes(self):
        copies = _copier_articles()
        try:
            self.assertFalse(copies.replace("/", "\\").rstrip("\\").endswith("lot5a-copies-articles"))
            for nom in ARTICLES:
                d = os.path.join(copies, nom)
                fiche = os.path.join(d, "fiche.json")
                avant = os.path.getmtime(fiche)
                taille = os.path.getsize(fiche)
                r = V.controler(d)
                self.assertEqual(os.path.getmtime(fiche), avant)
                self.assertEqual(os.path.getsize(fiche), taille)
                self.assertTrue(r["ok_entree"], (nom, r))
                self.assertFalse(r["ok_metahuman"], nom)
                self.assertEqual(r["bloquants"], [], (nom, r))
                self.assertEqual(r["code"], 1, (nom, r))
                print("verdict %s : peut entrer, pas prêt MetaHuman, code 1, avertissements %s" % (nom, r["avertissements"]))
        finally:
            shutil.rmtree(copies, onerror=_rendre_ecriture)
            self.assertFalse(os.path.isdir(copies))

    def test_fabriques_liste(self):
        avant = os.path.getmtime(FABRIQUES)
        r = _cli(["--liste", FABRIQUES, "--json"])
        self.assertEqual(os.path.getmtime(FABRIQUES), avant)
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        o = json.loads(r.stdout)
        ids = {a["id"]: a for a in o["articles"]}
        for ident in ("debardeur_test", "tshirt_mh_test"):
            self.assertIn(ident, ids)
            self.assertIn("statut manquant", ids[ident]["bloquants"])
            self.assertFalse(ids[ident]["ok_entree"])
        print("verdict fabriques : statut manquant sur " + ", ".join(ids))


def _png(hauteur):
    import struct
    import zlib

    def chunk(typ, data):
        return struct.pack(">I", len(data)) + typ + data + struct.pack(">I", zlib.crc32(typ + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", 8, hauteur, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)


def _mp4(secondes):
    # mvhd version 0 : échelle 1000, durée en ms. Le vérificateur lit cette boîte.
    echelle = 1000
    duree = int(secondes * echelle)
    corps = b"\x00\x00\x00\x00" + b"\x00" * 8 + struct.pack(">II", echelle, duree)
    return b"\x00\x00\x00\x20mvhd" + corps


def _contrat(os_piece=341, os_reference=341, ajoutes=None, entrejambe=0):
    return {
        "squelette_reference": "",
        "os_reference": os_reference,
        "os_piece": os_piece,
        "os_ajoutes": ajoutes or [],
        "armatures": 1,
        "sommets_sans_poids": 0,
        "influences_max": 4,
        "poids_interdits": 0,
        "entrejambe_fautifs": entrejambe,
        "pieces": {
            "tshirt": {
                "couche": 1, "boucles": 4, "trous": 0, "cible_mm": 5.7,
                "ecart_peau_mm": {"min": 5.4, "max": 6.0},
                "ecart_couche_mm": {"min": 2.1, "max": 3.8},
            },
            "boxer": {
                "couche": 0, "boucles": 3, "trous": 0, "cible_mm": 2.2,
                "ecart_peau_mm": {"min": 1.9, "max": 2.4},
            },
        },
    }


def _controle(peau=0):
    clips = {}
    for nom in ("idle", "walk", "run", "jump", "sit", "fold_arms", "climb"):
        clips[nom] = {"images": [{"frame": i, "tshirt": {"peau": peau, "auto": 0}, "boxer": {"peau": 0, "auto": 0}} for i in range(3)]}
    return {"clips": clips, "defaut_nomme": "", "video_secondes": 6.0}


class TestCoque(unittest.TestCase):
    def _poser(self, d, contrat, controle, hauteur=1600, secondes=6):
        essai = os.path.join(d, "Essais", "v1 - coque_metahuman 2026-12-12")
        rendus = os.path.join(essai, "rendus")
        os.makedirs(rendus)
        for piece in ("tshirt", "boxer"):
            for vue in ("face", "trois-quarts", "dos", "gros-plan", "face-sombre"):
                with open(os.path.join(rendus, "%s_%s.png" % (piece, vue)), "wb") as h:
                    h.write(_png(hauteur))
        with open(os.path.join(essai, "mouvement.mp4"), "wb") as h:
            h.write(_mp4(secondes))
        ref = os.path.join(d, "skel.fbx")
        with open(ref, "wb") as h:
            h.write(b"fbx")
        contrat = dict(contrat)
        contrat["squelette_reference"] = ref
        with open(os.path.join(essai, "contrat_technique.json"), "w", encoding="utf-8") as h:
            json.dump(contrat, h)
        with open(os.path.join(essai, "controle_traversees.json"), "w", encoding="utf-8") as h:
            json.dump(controle, h)
        with open(os.path.join(essai, "rapport.json"), "w", encoding="utf-8") as h:
            json.dump({"moteur": "coque_metahuman", "message": "coque MetaHuman, vêtement 3D"}, h)

    def _fiche(self):
        fiche = _fiche_ok()
        fiche["couche"] = 1
        fiche["emplacement"] = "Haut"
        fiche["version_retenue"] = "v1 - coque_metahuman 2026-12-12"
        return fiche

    def test_pret_si_les_mesures_passent(self):
        d = tempfile.mkdtemp(prefix="lot5b-coque-")
        try:
            os.makedirs(os.path.join(d, "Final"))
            with open(os.path.join(d, "folder.jpg"), "wb") as h:
                h.write(b"jpg")
            self._poser(d, _contrat(), _controle())
            with open(os.path.join(d, "fiche.json"), "w", encoding="utf-8") as h:
                json.dump(self._fiche(), h)
            r = V.controler(d)
            self.assertTrue(r["ok_entree"], r)
            self.assertTrue(r["ok_metahuman"], r)
            self.assertTrue(any("à définir" in a for a in r["avertissements"]), r)
            self.assertEqual(r["code"], 1, r)
        finally:
            shutil.rmtree(d, ignore_errors=True)

    def test_rendu_manquant_et_sommet_et_os(self):
        d = tempfile.mkdtemp(prefix="lot5b-coque-")
        try:
            self._poser(d, _contrat(os_piece=342, ajoutes=["os_en_trop"]), _controle(peau=3), hauteur=100)
            fiche = self._fiche()
            fiche["etat"] = "a_adapter"
            fiche["statut"] = "a-valider"
            fiche["version_retenue"] = ""
            fiche["vignette"] = ""
            with open(os.path.join(d, "fiche.json"), "w", encoding="utf-8") as h:
                json.dump(fiche, h)
            r = V.controler(d)
            self.assertTrue(r["ok_entree"], r)
            self.assertFalse(r["ok_metahuman"], r)
            self.assertEqual(r["code"], 1, r)
            self.assertTrue(any("rendu trop petit" in a for a in r["avertissements"]), r)
            self.assertTrue(any(a.startswith("peau qui traverse") for a in r["avertissements"]), r)
            self.assertTrue(any("os ajouté" in a for a in r["avertissements"]), r)
        finally:
            shutil.rmtree(d, ignore_errors=True)

    def test_tenue(self):
        shirt = {"id": "tshirt_blanc_base", "emplacement": "Haut", "couche": 1}
        tank = {"id": "debardeur", "emplacement": "Haut", "couche": 1}
        boxer = {"id": "boxer_gris_base", "emplacement": "SousVetementBas", "couche": 0}
        refus = V.controler_tenue([shirt, tank])
        self.assertFalse(refus["ok"], refus)
        self.assertTrue(any("Haut" in b for b in refus["bloquants"]))
        ok = V.controler_tenue([shirt, boxer])
        self.assertTrue(ok["ok"], ok)
        inverse = V.controler_tenue([
            {"id": "t", "emplacement": "Haut", "couche": 0},
            {"id": "b", "emplacement": "SousVetementBas", "couche": 1},
        ])
        self.assertFalse(inverse["ok"], inverse)
        self.assertTrue(V.controler_tenue([shirt])["ok"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
