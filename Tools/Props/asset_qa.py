"""Archi export checks, run inside Blender with --python-exit-code 1."""
import bpy, bmesh, sys, os, json, math
from pathlib import Path
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
import numpy as np

D = Path(sys.argv[sys.argv.index("--")+1])
GLB, FBX, REP = D/"model.glb", D/"model.fbx", D/"qa.json"
parts = json.loads((D/"parts.json").read_text("utf8"))
joints = json.loads((D/"joints.json").read_text("utf8"))
errors = []
EPS = 0.00025  # metres, contact tolerance for baked seams


def shell(name, faces, world):
    verts = list({v for f in faces for v in f.verts})
    index = {v:i for i,v in enumerate(verts)}
    points = [world @ v.co for v in verts]
    tree = BVHTree.FromPolygons(points, [[index[v] for v in f.verts] for f in faces])
    lo = np.min(points, axis=0)
    hi = np.max(points, axis=0)
    return name, points, tree, lo, hi


def touches(a,b):
    if np.any(a[3] > b[4]+EPS) or np.any(b[3] > a[4]+EPS):
        return False
    if a[2].overlap(b[2]):
        return True
    for x,y in ((a,b),(b,a)):
        if any(y[2].find_nearest(p, EPS)[0] is not None for p in x[1]):
            return True
    return False


def disconnected(shells):
    # Flood from the largest shell, never from the object origins or bounding boxes.
    root = max(range(len(shells)), key=lambda i: np.prod(shells[i][4]-shells[i][3]))
    pending = [root]
    unseen = set(range(len(shells))) - {root}
    while pending:
        a = shells[pending.pop()]
        for j in list(unseen):
            if touches(a,shells[j]):
                unseen.remove(j)
                pending.append(j)
    return [dict(node=shells[i][0], min_mm=(shells[i][3]*1000).astype(float).round(2).tolist(),
                 max_mm=(shells[i][4]*1000).astype(float).round(2).tolist()) for i in sorted(unseen)]


def components(o,bm):
    bm.faces.index_update()
    seen = set()
    for f in bm.faces:
        if f.index in seen: continue
        faces = []
        st = [f]; seen.add(f.index)
        while st:
            g = st.pop()
            faces.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen: seen.add(h.index); st.append(h)
        yield shell(o.name,faces,o.matrix_world)


def check_pose(label,objects):
    group = []
    for obj in objects.values():
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        group.extend(components(obj,bm))
        bm.free()
    loose = disconnected(group)
    if loose:
        errors.append(label + " disconnected: " + str(loose[:2]))


def articulation(label):
    objects = {o.name:o for o in bpy.context.scene.objects if o.type=='MESH'}
    if set(objects) != {'Body', *joints}:
        errors.append(label + ': unexpected hierarchy '+str(sorted(objects)))
        return
    if label=="FBX":
        check_pose(label,objects)
    rest = {name:obj.matrix_basis.copy() for name,obj in objects.items()}
    for name,j in joints.items():
        obj = objects[name]
        pivot = Vector(j["pivot_m"])
        if obj.parent != objects[j["parent"]] or (obj.matrix_world.translation-pivot).length > 1e-5:
            errors.append(label + ': incorrect parent or pivot '+name)
            continue
        # Exercise the reimported hierarchy in Blender space and check an off-axis witness.
        axis = Vector(tuple(float(k==j["axis"]) for k in "XYZ"))
        initial = obj.matrix_world.copy()
        motion = Matrix.Translation(axis*j["slide_cm"]/100) @ Matrix.Rotation(math.radians(j["angle"]),4,axis)
        point = max((v.co.copy() for v in obj.data.vertices),key=lambda p: p.cross(axis).length)
        expected = pivot + motion @ (initial @ point - pivot)
        obj.matrix_world = initial @ motion
        bpy.context.view_layer.update()
        if (obj.matrix_world @ point-expected).length > 1e-5 or (expected-initial @ point).length < 1e-5:
            errors.append(label + ': motion failed '+name)
        obj.matrix_world = initial
        bpy.context.view_layer.update()
    for fraction in (0.5,1.0):
        for name,j in joints.items():
            axis = Vector(tuple(float(k==j["axis"]) for k in "XYZ"))
            objects[name].matrix_basis = (rest[name] @ Matrix.Translation(axis*j["slide_cm"]*fraction/100)
                @ Matrix.Rotation(math.radians(j["angle"])*fraction,4,axis))
        bpy.context.view_layer.update()
        check_pose(label+" motion "+str(fraction),objects)


shells = []

bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=str(GLB))
meshes = [o for o in S.objects if o.type == 'MESH']
R = {"file": os.path.basename(GLB)}
co = np.concatenate([np.array([(o.matrix_world @ v.co)[:] for v in o.data.vertices]) for o in meshes])
mn, mx = co.min(0), co.max(0); ext = mx - mn
R["dims_cm"] = {"L": round(ext[0] * 100, 2), "P": round(ext[1] * 100, 2), "H": round(ext[2] * 100, 2)}

bc = np.array([(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, mn[2]])
R["pivot_offset_mm"] = {"x": round(bc[0] * 1000, 3), "y": round(bc[1] * 1000, 3), "z": round(bc[2] * 1000, 3), "dist": round(float(np.linalg.norm(bc)) * 1000, 3)}
tris = 0; verts = 0; nm = 0; bnd = 0; wverts = 0; uv_layers = []; overlap = []; outside = 0; uvtris = 0
G = 1024
grid = np.zeros((G, G), np.int32)
for o in meshes:
    me = o.data
    tris += sum(len(p.vertices) - 2 for p in me.polygons); verts += len(me.vertices)
    uv_layers.append(len(me.uv_layers))
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    wverts += len(bm.verts)
    nm += sum(1 for e in bm.edges if not e.is_manifold and not e.is_boundary)
    bnd += sum(1 for e in bm.edges if e.is_boundary)
    shells.extend(components(o,bm))
    bm.free()
    if me.uv_layers:
        uvl = me.uv_layers.active.data
        me.calc_loop_triangles()
        for lt in me.loop_triangles:
            uv = np.array([uvl[i].uv[:] for i in lt.loops])
            uvtris += 1
            if (uv < -1e-4).any() or (uv > 1 + 1e-4).any(): outside += 1
            p = uv * G - 0.5
            a, b, c = p
            det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
            if abs(det) < 1e-12: continue
            xi0, xi1 = int(max(0, math.floor(p[:, 0].min()))), int(min(G - 1, math.ceil(p[:, 0].max())))
            yi0, yi1 = int(max(0, math.floor(p[:, 1].min()))), int(min(G - 1, math.ceil(p[:, 1].max())))
            if xi1 < xi0 or yi1 < yi0: continue
            X, Y = np.meshgrid(np.arange(xi0, xi1 + 1), np.arange(yi0, yi1 + 1))
            l1 = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / det
            l2 = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / det
            l3 = 1 - l1 - l2
            ins = (l1 > 1e-6) & (l2 > 1e-6) & (l3 > 1e-6)
            grid[Y[ins], X[ins]] += 1
cov = int((grid > 0).sum()); ov = int((grid > 1).sum())
R["triangles"] = tris; R["vertices_blender_import"] = verts; R["vertices_welded"] = wverts
R["islands_mesh"] = len(shells); R["non_manifold_edges"] = nm; R["boundary_edges_open"] = bnd
R["uv"] = {"layers": uv_layers, "tris_outside_0_1": outside, "uv_coverage_pct": round(cov / G / G * 100, 2), "overlap_texels_pct_of_covered": round(ov / max(cov, 1) * 100, 3), "raster": G}
def upstream_image(sock, depth=0):
    if not sock.is_linked or depth > 6: return None
    n = sock.links[0].from_node
    if n.type == 'TEX_IMAGE' and n.image: return "%s (%dx%d)" % (n.image.name, n.image.size[0], n.image.size[1])
    for i in n.inputs:
        r = upstream_image(i, depth + 1)
        if r: return r
    return None
mats = {}
for o in meshes:
    for m in o.data.materials:
        if not m or m.name in mats or not m.node_tree: continue
        b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if not b: continue
        e = {}
        for k in ("Base Color", "Normal", "Roughness", "Metallic"):
            img = upstream_image(b.inputs[k])
            if img: e[k] = "texture: " + img
            else:
                v = b.inputs[k].default_value
                e[k] = "constante: " + (str([round(x, 3) for x in v][:3]) if hasattr(v, "__len__") else str(round(v, 3))) if k != "Normal" else "absente"
        mats[m.name] = e
R["materials"] = mats
R["material_count"] = len(mats)
R["file_size_kb"] = {"glb": round(os.path.getsize(GLB) / 1024, 1)}
R["budget_ok_15k_tris"] = tris <= 15000
R["floating"] = disconnected(shells)
R["joints"] = list(joints)
if R["floating"]: errors.append("Disconnected geometry")
if not R["budget_ok_15k_tris"]: errors.append("Triangle budget")
if not all(uv_layers) or outside or R["uv"]["overlap_texels_pct_of_covered"] > 0.1 or not cov:
    errors.append("Invalid UV atlas")
if nm or bnd: errors.append("Broken surface")
if np.linalg.norm(bc)>EPS: errors.append("Root pivot")
if max(abs(ext*100-np.array(parts["target_cm"]))) > 0.31: errors.append("Dimensions")
if not mats or any(not v.startswith("texture:") for mat in mats.values() for v in mat.values()):
    errors.append("Missing PBR map")
articulation("GLB")
if FBX.is_file():
    R["file_size_kb"]["fbx"] = round(FBX.stat().st_size / 1024, 1)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(FBX))
    articulation("FBX")
R["errors"] = errors
R["passed"] = not errors
REP.write_text(json.dumps(R, indent=2), encoding='utf8')
if errors:
    raise ValueError(str(errors))
print("QA passed", R["dims_cm"], R["triangles"], "triangles")
