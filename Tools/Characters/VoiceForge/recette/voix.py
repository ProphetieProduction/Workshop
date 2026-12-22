# -*- coding: utf-8 -*-
"""Une voix en fabrication : sa definition (<travail>/<ID>/voix.json), ses dossiers, ses choix, l'etat de chaque etape.

Definition : id, description (anglais, physique seulement), description_fr, nom_court, accent, candidats (seeds VoiceDesign),
seed (graine retenue, ecrite par choisir_graine), source (voix -01 dont on garde la graine : remake -02), plage_f0 (facultatif).
Sans voix.json, on relit les anciennes configs de la serie (Tools/Integrations/Qwen3-TTS/config-*.json, lecture seule).
Disposition du travail (ancienne disposition acceptee aussi : choix-segments.json / choix-invite.json communs, cles = ID) :
  <travail>/<ID>/voix.json, graines/s<seed>.wav, analyse-graines.json, choix-graine.json,
  segments/p<n>_k<k>.wav, analyse-segments.json, choix-segments.json, maitre.json, invites/seg<n>.wav, sondes/seg<n>_q<j>_k<k>.wav,
  analyse-sondage.json, choix-invite.json, tests.json, analyse-final.json, comparer.json, journal.json
"""
import json
import re
import time
import zlib
from pathlib import Path

from . import standard as S

ID_RE = re.compile(r"^VM-([HF])(\d{1,3})-([A-Z0-9]+)-(\d{2})$")


class ErreurRecette(Exception):
    """Erreur lisible (entree manquante, voix intouchable...) : l'interface l'affiche telle quelle."""


def lire_json(p, defaut=None):
    p = Path(p)
    if not p.exists():
        return defaut
    return json.loads(p.read_text(encoding="utf-8"))


def ecrire_json(p, o):
    p = Path(p)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(p.suffix + ".tmp")
    tmp.write_text(json.dumps(o, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    tmp.replace(p)


def verifier_id(vid):
    m = ID_RE.match(vid or "")
    if not m:
        raise ErreurRecette(f"ID invalide : {vid!r} (attendu VM-<H|F><age>-<TIMBRE>-<NN>, ex. VM-F30-DOUCE-01)")
    return m


def seeds_candidats(vid, n=S.CANDIDATES_GRAINE):
    """Seeds VoiceDesign par defaut d'une voix nouvelle : n seeds consecutives tirees de l'ID (stables)."""
    base = 20000 + (zlib.crc32(vid.encode("utf-8")) % 7000) * 10
    return [base + i for i in range(1, n + 1)]


class Voix:
    def __init__(self, vid, travail=None):
        verifier_id(vid)
        self.id = vid
        self.racine_travail = Path(travail).resolve() if travail else S.travail()
        self.dossier = self.racine_travail / vid
        self.catalogue = S.modeles() / vid
        self.d = self._definition()

    # ------------------------------------------------------------ definition
    def _definition(self):
        d = lire_json(self.dossier / "voix.json")
        if d is not None:
            return d
        for cfg in S.CONFIGS_ANCIENNES:
            c = lire_json(cfg, {}) or {}
            for v in c.get("voix", []):
                if v.get("id") == self.id:
                    return dict(v, importee_de=str(cfg.relative_to(S.ENGINE)).replace("\\", "/"))
        return None

    @property
    def existe(self):
        return self.d is not None

    def exiger(self):
        if not self.existe:
            raise ErreurRecette(f"{self.id} : voix inconnue (aucun {self.dossier / 'voix.json'}). Definis-la d'abord : python -m recette definir --voix {self.id} --description \"...\"")
        return self

    @property
    def sexe(self):
        return ID_RE.match(self.id).group(1)

    @property
    def age(self):
        return int(ID_RE.match(self.id).group(2))

    @property
    def source(self):
        return (self.d or {}).get("source")

    @property
    def nouvelle(self):
        return not self.source

    def seed(self):
        """Seed de la graine retenue : le choix (choix-graine.json), sinon la definition."""
        c = lire_json(self.dossier / "choix-graine.json")
        if c and c.get("seed") is not None:
            return int(c["seed"])
        s = (self.d or {}).get("seed")
        return int(s) if s is not None else None

    def candidats(self):
        return list((self.d or {}).get("candidats") or [])

    def plage_f0(self):
        return (self.d or {}).get("plage_f0") or S.plage_f0((self.d or {}).get("description", ""), self.sexe)

    # ------------------------------------------------------------ fichiers
    def candidate(self, s):
        return self.dossier / "graines" / f"s{s}.wav"

    def graine_catalogue(self):
        """recette/graine.wav : celle de la voix source (remake -02 d'une -01), sinon la sienne."""
        return S.modeles() / (self.source or self.id) / "recette" / "graine.wav"

    def segment(self, n, k):
        return self.dossier / "segments" / f"p{n}_k{k}.wav"

    def invite(self, n):
        return self.dossier / "invites" / f"seg{n}.wav"

    def sonde(self, n, j, k):
        return self.dossier / "sondes" / f"seg{n}_q{j}_k{k}.wav"

    def maitre(self):
        return self.catalogue / "reference" / f"{self.id}__reference.wav"

    def prompt_retenu(self):
        return self.catalogue / "reference" / f"{self.id}__prompt_retenu.wav"

    def test(self, code):
        return self.catalogue / "test" / f"{self.id}__capacite_{code}.wav"

    def ecoute(self):
        return self.catalogue / "ecoute" / f"{self.id}__ecoute.mp3"

    def fiche(self):
        return lire_json(self.catalogue / "fiche.json")

    def etat_catalogue(self):
        f = self.fiche()
        return (f or {}).get("etat")

    def proteger(self, quoi):
        """Refuse d'ecrire dans le catalogue d'une voix approuvee ou verrouillee."""
        e = self.etat_catalogue()
        if e in S.ETATS_INTOUCHABLES:
            raise ErreurRecette(f"{self.id} est « {e} » : la recette ne touche plus a ses fichiers ({quoi}). Fais une nouvelle voix (nouvel ID).")
        # Deja au catalogue, mais son travail n'est pas ici (voix de l'ancienne serie) : on ne la refabrique pas de zero par megarde.
        if self.fiche() is not None and not (self.dossier / "voix.json").exists() and not (self.dossier / "maitre.json").exists():
            raise ErreurRecette(f"{self.id} est deja au catalogue et son travail n'est pas dans {self.racine_travail} (ancienne serie : "
                                f"--travail Tools/Integrations/Qwen3-TTS/travail-serie). On ne la refait pas de zero : fais une nouvelle voix (nouvel ID).")

    # ------------------------------------------------------------ choix (nouvelle disposition, sinon ancienne)
    def _choix(self, nom):
        c = lire_json(self.dossier / nom)
        if c is not None:
            return c
        commun = lire_json(self.racine_travail / nom, {}) or {}
        if self.id in commun:
            v = commun[self.id]
            return {"choix": v, "par": "ancien fichier commun"} if not isinstance(v, dict) or "choix" not in v else v
        return None

    def choix_segments(self):
        """{"1": k, ..., "6": k} ou None."""
        c = self._choix("choix-segments.json")
        if c is None:
            return None
        return {str(k): int(v) for k, v in (c.get("choix") if "choix" in c else c).items()}

    def choix_invite(self):
        c = self._choix("choix-invite.json")
        if c is None:
            return None
        return int(c["choix"] if isinstance(c, dict) else c)

    # ------------------------------------------------------------ journal (provenance)
    def noter(self, etape, **info):
        j = lire_json(self.dossier / "journal.json", {}) or {}
        j[etape] = dict(info, date=time.strftime("%Y-%m-%d %H:%M:%S"))
        ecrire_json(self.dossier / "journal.json", j)

    def journal(self):
        return lire_json(self.dossier / "journal.json", {}) or {}


def definir(vid, description=None, description_fr=None, nom_court=None, accent="North American", candidats=None, source=None,
            plage_f0=None, travail=None, remplacer=False):
    """Ecrit <travail>/<ID>/voix.json. Voix nouvelle : description physique (anglais) exigee ; remake : source = ID d'une voix -01."""
    m = verifier_id(vid)
    v = Voix(vid, travail)
    if (v.dossier / "voix.json").exists() and not remplacer:
        raise ErreurRecette(f"{vid} est deja definie ({v.dossier / 'voix.json'}) ; --remplacer pour la redefinir")
    if v.catalogue.exists() and (v.catalogue / "fiche.json").exists() and not remplacer:
        raise ErreurRecette(f"{vid} existe deja au catalogue : un ID n'est jamais reutilise, prends le numero suivant")
    if source:
        verifier_id(source)
        if not (S.modeles() / source / "recette" / "graine.wav").exists():
            raise ErreurRecette(f"source {source} : pas de recette/graine.wav au catalogue")
        sfiche = lire_json(S.modeles() / source / "fiche.json", {}) or {}
        d = dict(id=vid, source=source, seed=(sfiche.get("graine") or {}).get("seed_voicedesign") or (sfiche.get("recette") or {}).get("graine_voicedesign"),
                 description=description or sfiche.get("description_physique") or "", description_fr=description_fr or sfiche.get("description_fr") or sfiche.get("description") or "",
                 nom_court=nom_court or sfiche.get("nom_court") or "", accent=accent)
    else:
        if not (description or "").strip():
            raise ErreurRecette("voix nouvelle : la description physique (anglais) est exigee")
        d = dict(id=vid, description=description.strip(), description_fr=(description_fr or "").strip(), nom_court=(nom_court or "").strip(),
                 accent=accent or "North American", candidats=[int(x) for x in (candidats or seeds_candidats(vid))])
    if plage_f0:
        d["plage_f0"] = [float(plage_f0[0]), float(plage_f0[1])]
    d["sexe"] = m.group(1)
    d["age"] = int(m.group(2))
    d["date"] = time.strftime("%Y-%m-%d")
    d["standard"] = S.STANDARD
    ecrire_json(v.dossier / "voix.json", d)
    return d


def lister(travail=None):
    """Les ID connus : ceux du travail et ceux du catalogue."""
    ids = set()
    t = Path(travail).resolve() if travail else S.travail()
    if t.exists():
        ids |= {p.name for p in t.iterdir() if p.is_dir() and ID_RE.match(p.name)}
    if S.modeles().exists():
        ids |= {p.name for p in S.modeles().iterdir() if p.is_dir() and ID_RE.match(p.name)}
    return sorted(ids)
