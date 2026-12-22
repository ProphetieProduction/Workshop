"""C4. Lit controle_traversees.json. Zéro partout, ou défaut nommé et pièces a-corriger.

    python test_controle_traversees.py <dossier du json>
    python test_controle_traversees.py            (lot 5c : autonome)

Sans argument, le test crée son propre dossier (tempfile.mkdtemp), y écrit un controle_traversees.json d'essai
(et une vidéo factice), vérifie qu'il passe, vérifie qu'un rapport fautif est refusé, puis efface le dossier.
Il ne lit ni %TEMP% d'un autre lot ni aucun chemin absolu.
"""
import json
import os
import shutil
import sys
import tempfile

ATTENDUS = ("idle", "walk", "run", "jump", "sit", "fold_arms", "climb", "lift_heavy")


def verifier(dossier):
    chemin = os.path.join(dossier, "controle_traversees.json")
    rapport = json.load(open(chemin, encoding="utf-8"))
    erreurs = []
    clips = rapport.get("clips") or {}
    manquants = set(rapport.get("manquants") or [])
    for nom in ATTENDUS:
        if nom not in clips and nom not in manquants:
            erreurs.append("clip absent sans être listé : " + nom)
            continue
        if nom not in clips:
            continue
        images = clips[nom].get("images") or []
        if len(images) < 3:
            erreurs.append(nom + " : moins de 3 images")
        if not any(im.get("extreme") for im in images):
            erreurs.append(nom + " : pas d'image extrême")
    if "root" not in (rapport.get("os_animation_absents") or []):
        erreurs.append("l'os root du clip n'est pas listé")
    video = rapport.get("video") or ""
    secondes = float(rapport.get("video_secondes") or 0)
    if not video or not os.path.isfile(video) or os.path.getsize(video) < 1000:
        erreurs.append("vidéo absente")
    if not (5.0 <= secondes <= 10.0):
        erreurs.append("durée hors 5 à 10 s : %s" % secondes)
    somme = 0
    for clip in clips.values():
        for im in clip.get("images") or []:
            for piece in ("tshirt", "boxer"):
                somme += int((im.get(piece) or {}).get("peau") or 0)
                somme += int((im.get(piece) or {}).get("auto") or 0)
            somme += int((im.get("couche") or {}).get("peau") or 0)
    if somme:
        if not str(rapport.get("defaut_nomme") or "").strip():
            erreurs.append("peau %d sans défaut nommé" % somme)
        statut = rapport.get("statut") or {}
        for piece in ("tshirt", "boxer"):
            if statut.get(piece) != "a-corriger":
                erreurs.append(piece + " devrait rester a-corriger")
    if erreurs:
        print("CONTROLE_ECHEC")
        for e in erreurs:
            print(" -", e)
        return 1
    print("CONTROLE_OK clips %d peau_somme %d video %.1fs" % (len(clips), somme, secondes))
    return 0


def rapport_essai(dossier, fautif=False):
    """Un rapport complet : 8 clips (3 images, une extrême), os root listé, vidéo de 6 s, peau non nulle,
    défaut nommé, deux pièces a-corriger. fautif=True retire le défaut nommé : il doit être refusé."""
    video = os.path.join(dossier, "mouvement.mp4")
    with open(video, "wb") as f:
        f.write(b"\0" * 4096)
    clips = {}
    for nom in ATTENDUS:
        clips[nom] = {"images": [
            {"image": i, "extreme": i == 1, "tshirt": {"peau": 3, "auto": 0}, "boxer": {"peau": 1, "auto": 0},
             "couche": {"peau": 0}} for i in range(3)]}
    rapport = {"clips": clips, "manquants": [], "os_animation_absents": ["root"], "video": video,
               "video_secondes": 6.0, "defaut_nomme": "" if fautif else "hanche et aisselle (essai)",
               "statut": {"tshirt": "a-corriger", "boxer": "a-corriger"}}
    with open(os.path.join(dossier, "controle_traversees.json"), "w", encoding="utf-8") as f:
        json.dump(rapport, f, ensure_ascii=False)


def autonome():
    dossier = tempfile.mkdtemp(prefix="lot5c-traversees-")
    try:
        rapport_essai(dossier)
        bon = verifier(dossier)
        rapport_essai(dossier, fautif=True)
        print("(rapport fautif attendu refusé :)")
        mauvais = verifier(dossier)
    finally:
        shutil.rmtree(dossier, ignore_errors=True)
    ok = bon == 0 and mauvais == 1 and not os.path.exists(dossier)
    print("AUTONOME_%s rapport valide %s, rapport fautif %s, dossier effacé %s" % (
        "OK" if ok else "ECHEC", "accepté" if bon == 0 else "refusé", "refusé" if mauvais == 1 else "accepté",
        not os.path.exists(dossier)))
    return 0 if ok else 1


def main():
    if len(sys.argv) >= 2:
        return verifier(sys.argv[1])
    return autonome()


if __name__ == "__main__":
    sys.exit(main())
