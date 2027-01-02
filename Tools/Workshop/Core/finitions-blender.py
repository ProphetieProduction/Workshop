"""Traitement d'une finition sur un GLB, dans Blender (lance par noyau/finitions.js, jamais a la main sur le Catalogue).

Usage : blender -b --factory-startup --python finitions-blender.py -- MODE ENTREE.glb SORTIE.glb [--ratio R] [--facteur F] [--max M]
  MODE alleger | lowpoly : modificateur DECIMATE (collapse), ratio = part des triangles gardee (0.5 = moitie).
                           UV, materiaux, groupes de sommets (poids de squelette) gardes ; un maillage avec cles de forme est laisse tel quel.
  MODE upscale           : chaque texture couleur est agrandie F fois (par defaut 2), sans depasser M pixels de cote (par defaut 4096).
                           Real-ESRGAN local (--realesrgan exe, modele realesrgan-x4plus) puis ajustement a la taille visee.
                           Repli : interpolation Blender si l'outil manque, echoue, ou si la texture est une carte de donnees (Non-Color).
  MODE retexturer        : --couleur #rrggbb et/ou --matiere metal|plastique|bois|pierre|tissu|caoutchouc (T-000637, sans IA).
                           Couleur : chaque texture de couleur de base est recolorée (son relief de lumière est gardé : luminance x couleur) ;
                           un matériau sans texture reçoit la couleur directement. Matière : métal et rugosité du matériau.
Derniere ligne utile imprimee : FINITION_RESULTAT {json}
"""
from pathlib import Path as _RootPath
from runpy import run_path as _load_studio
_load_studio(str(_RootPath(__file__).resolve().parents[3] / "Launcher/Storage/studio_temp.py"))["redirect"]()
import bpy, sys, json, os, shutil, struct, subprocess, tempfile

argv = sys.argv[sys.argv.index('--') + 1:]
mode, src, dst = argv[0], argv[1], argv[2]
opts = {}
i = 3
while i < len(argv):
    if argv[i].startswith('--') and i + 1 < len(argv):
        opts[argv[i][2:]] = argv[i + 1]
        i += 2
    else:
        i += 1

def triangles():
    n = 0
    for o in bpy.data.objects:
        if o.type == 'MESH':
            o.data.calc_loop_triangles()
            n += len(o.data.loop_triangles)
    return n

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
res = {'mode': mode, 'triangles_avant': triangles()}

if mode in ('alleger', 'lowpoly'):
    ratio = float(opts.get('ratio', 0.5 if mode == 'alleger' else 0.2))
    if not 0.01 <= ratio < 1:
        raise SystemExit('ratio hors limites (0.01 a 0.99) : %s' % ratio)
    res['ratio'] = ratio
    ignores = []
    for o in [x for x in bpy.data.objects if x.type == 'MESH']:
        if o.data.shape_keys:
            ignores.append(o.name)
            continue
        if o.data.users > 1:
            o.data = o.data.copy()
        m = o.modifiers.new('Finition', 'DECIMATE')
        m.decimate_type = 'COLLAPSE'
        m.ratio = ratio
        m.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = o
        with bpy.context.temp_override(object=o, active_object=o):
            bpy.ops.object.modifier_apply(modifier=m.name)
    res['ignores_cles_de_forme'] = ignores
elif mode == 'upscale':
    f = float(opts.get('facteur', 2))
    mx = int(opts.get('max', 4096))
    res['facteur'] = f
    exe = opts.get('realesrgan') or ''
    ia_actif = bool(exe) and os.path.isfile(exe)
    panne = None

    def png_taille(chemin):
        with open(chemin, 'rb') as fh:
            sig = fh.read(24)
        if sig[:8] != b'\x89PNG\r\n\x1a\n':
            raise RuntimeError('sortie Real-ESRGAN illisible')
        return struct.unpack('>II', sig[16:24])

    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from materiel import reserve

    def lancer_realesrgan(src, dst):
        modele = os.path.join(os.path.dirname(exe), 'models')
        cmd = [exe, '-i', src, '-o', dst, '-n', 'realesrgan-x4plus', '-s', '4', '-t', '256', '-f', 'png', '-m', modele, '-g', '0']
        flags = {'creationflags': 0x08000000} if os.name == 'nt' else {}
        with reserve("gpu", "workshop/upscale"):
            r = subprocess.run(cmd, cwd=os.path.dirname(exe), capture_output=True, timeout=540, **flags)
        if r.returncode != 0 or not os.path.isfile(dst) or os.path.getsize(dst) < 32:
            err = (r.stderr or r.stdout or b'').decode('utf-8', 'replace').strip().splitlines()
            raise RuntimeError(err[-1] if err else 'code %s' % r.returncode)

    def est_donnee(img):
        # Cartes (normales, rugosité, métal) : l'IA les abîme. L'import glTF les marque Non-Color.
        nom = (img.colorspace_settings.name or '').strip().lower()
        return nom in ('non-color', 'raw', 'data', 'linear', 'linear rec.709')

    def upscale_ia(img, nw, nh):
        """Écrit dans img une version nw×nh. Real-ESRGAN ×4 (une ou deux passes), puis échelle exacte. Lève si échec."""
        import numpy as np
        dossier = tempfile.mkdtemp(prefix='finition-upscale-')
        chemin_avant, format_avant = img.filepath_raw, img.file_format
        try:
            src = os.path.join(dossier, 'in.png')
            img.filepath_raw = src
            img.file_format = 'PNG'
            img.save()
            if not os.path.isfile(src):
                raise RuntimeError('texture non enregistree')
            courant, cw, ch, passe = src, img.size[0], img.size[1], 0
            while cw < nw or ch < nh:
                passe += 1
                if passe > 2:
                    break
                dst = os.path.join(dossier, 'passe-%d.png' % passe)
                lancer_realesrgan(courant, dst)
                cw, ch = png_taille(dst)
                courant = dst
            if cw < nw or ch < nh:
                raise RuntimeError('Real-ESRGAN n a pas atteint la taille visee')
            up = bpy.data.images.load(courant)
            try:
                if tuple(up.size) != (nw, nh):
                    up.scale(nw, nh)
                pix = np.empty(nw * nh * 4, dtype=np.float32)
                up.pixels.foreach_get(pix)
            finally:
                bpy.data.images.remove(up)
            w0, h0 = img.size
            src_pix = np.empty(w0 * h0 * 4, dtype=np.float32)
            img.pixels.foreach_get(src_pix)
            if float(src_pix[3::4].min()) < 0.999:
                copie = img.copy()
                try:
                    copie.scale(nw, nh)
                    ap = np.empty(nw * nh * 4, dtype=np.float32)
                    copie.pixels.foreach_get(ap)
                    pix[3::4] = ap[3::4]
                finally:
                    bpy.data.images.remove(copie)
            else:
                pix[3::4] = 1.0
            if img.packed_file:
                img.unpack(method='REMOVE')
            if tuple(img.size) != (nw, nh):
                img.scale(nw, nh)
            img.pixels.foreach_set(pix)
            img.file_format = 'PNG'
            img.filepath_raw = chemin_avant
            img.update()
            img.pack()
        except Exception:
            img.filepath_raw = chemin_avant
            img.file_format = format_avant
            raise
        finally:
            shutil.rmtree(dossier, ignore_errors=True)

    textures = []
    for img in list(bpy.data.images):
        if img.type != 'IMAGE' or img.size[0] == 0 or not img.users:
            continue
        w, h = img.size
        k = min(f, mx / float(max(w, h)))
        nw, nh = int(round(w * k)), int(round(h * k))
        if nw <= w and nh <= h:
            textures.append({'nom': img.name, 'avant': [w, h], 'apres': [w, h], 'note': 'deja au maximum'})
            continue
        methode = 'interpolation'
        if ia_actif and not est_donnee(img):
            try:
                upscale_ia(img, nw, nh)
                methode = 'ia'
            except Exception as e:
                panne = str(e).strip().replace('\n', ' ')[:160]
                ia_actif = False
                if tuple(img.size) != (nw, nh):
                    img.scale(nw, nh)
        else:
            img.scale(nw, nh)
        textures.append({'nom': img.name, 'avant': [w, h], 'apres': [nw, nh], 'methode': methode, 'espace': img.colorspace_settings.name})
    res['textures'] = textures
    if not textures:
        raise SystemExit('aucune texture dans ce modele')
    faits = [t['methode'] for t in textures if 'methode' in t]
    if not faits:
        res['methode'] = 'inchange'
    elif all(m == 'ia' for m in faits):
        res['methode'] = 'ia'
    elif any(m == 'ia' for m in faits):
        res['methode'] = 'mixte'
    else:
        res['methode'] = 'interpolation'
    if any(m == 'ia' for m in faits):
        res['moteur'] = 'realesrgan-x4plus'
    if panne:
        res['repli'] = panne
elif mode == 'retexturer':
    import numpy as np
    couleur = opts.get('couleur')
    matiere = opts.get('matiere')
    if not couleur and not matiere:
        raise SystemExit('retexturer : couleur ou matiere requise')
    MATIERES = {'metal': (1.0, 0.3), 'plastique': (0.0, 0.35), 'bois': (0.0, 0.8), 'pierre': (0.0, 0.9), 'tissu': (0.0, 1.0), 'caoutchouc': (0.0, 0.95)}
    if matiere and matiere not in MATIERES:
        raise SystemExit('matiere inconnue : %s' % matiere)
    rgb = None
    if couleur:
        h = couleur.lstrip('#')
        if len(h) != 6:
            raise SystemExit('couleur inconnue : %s' % couleur)
        s2l = lambda c: (c / 12.92) if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4  # sRGB (le hex de l'utilisateur) -> lineaire (valeur d'un materiau sans texture)
        rgb = [int(h[k:k + 2], 16) / 255.0 for k in (0, 2, 4)]
        res['couleur'] = '#' + h.lower()
    if matiere:
        res['matiere'] = matiere
    materiaux, textures, vues = [], [], set()
    for mat in bpy.data.materials:
        if not mat.use_nodes or not mat.users:
            continue
        for nd in mat.node_tree.nodes:
            if nd.type != 'BSDF_PRINCIPLED':
                continue
            if matiere:
                nd.inputs['Metallic'].default_value, nd.inputs['Roughness'].default_value = MATIERES[matiere]
            if rgb:
                lie = nd.inputs['Base Color'].links
                img = lie[0].from_node.image if lie and lie[0].from_node.type == 'TEX_IMAGE' else None
                if img is not None and img.size[0] > 0:
                    if img.name not in vues:
                        vues.add(img.name)
                        w, h2 = img.size
                        a = np.empty(w * h2 * 4, dtype=np.float32)
                        img.pixels.foreach_get(a)
                        a = a.reshape(-1, 4)
                        lum = a[:, 0] * 0.2126 + a[:, 1] * 0.7152 + a[:, 2] * 0.0722  # valeurs telles que stockees (sRGB), comme le hex demande
                        k = lum / max(float(lum.mean()), 1e-4)
                        a[:, :3] = np.clip(np.outer(k, rgb), 0.0, 1.0)
                        img.pixels.foreach_set(a.ravel())
                        img.update()
                        img.pack()
                        textures.append({'nom': img.name, 'taille': [w, h2], 'moyenne_rvb': [round(float(a[:, c].mean()), 3) for c in range(3)]})
                else:
                    nd.inputs['Base Color'].default_value = (s2l(rgb[0]), s2l(rgb[1]), s2l(rgb[2]), 1.0)
            materiaux.append(mat.name)
    res['materiaux'] = sorted(set(materiaux))
    res['textures'] = textures
    if not materiaux:
        raise SystemExit('aucun materiau a retexturer dans ce modele')
else:
    raise SystemExit('mode inconnu : ' + mode)

res['triangles_apres'] = triangles()
bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_apply=False, export_animations=True, export_image_format='AUTO')
res['sortie_octets'] = os.path.getsize(dst)
print('FINITION_RESULTAT ' + json.dumps(res))