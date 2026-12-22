# render_board.py - 6 vues identiques (studio fixe) pour n'importe quel GLB
# usage: blender -b -P render_board.py -- in.glb outdir
import bpy, math, os, sys, json
from mathutils import Vector
A = sys.argv[sys.argv.index("--") + 1:]
SRC, OUTD = A[0], A[1]
os.makedirs(OUTD, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
def gpu():
    pr = bpy.context.preferences.addons['cycles'].preferences
    for t in ('OPTIX', 'CUDA'):
        try:
            pr.compute_device_type = t; pr.get_devices()
            if any(d.type == t for d in pr.devices):
                for d in pr.devices: d.use = (d.type == t)
                S.cycles.device = 'GPU'; return t
        except Exception: pass
    return 'CPU'
S.render.engine = 'CYCLES'; dev = gpu()
S.cycles.samples = 32; S.cycles.use_denoising = True
S.render.resolution_x = 640; S.render.resolution_y = 600
S.render.film_transparent = False
S.view_settings.view_transform = 'AgX'; S.view_settings.look = 'None'
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in S.objects if o.type == 'MESH']
bpy.context.view_layer.update()
pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
ctr = (mn + mx) / 2; ext = mx - mn; R = ext.length / 2
# world + floor
w = bpy.data.worlds.new("W"); S.world = w
try: w.use_nodes = True
except Exception: pass
w.node_tree.nodes["Background"].inputs[0].default_value = (0.22, 0.22, 0.23, 1)
w.node_tree.nodes["Background"].inputs[1].default_value = 0.6
bpy.ops.mesh.primitive_plane_add(size=50, location=(ctr.x, ctr.y, mn.z))
fl = bpy.context.active_object
fm = bpy.data.materials.new("floor")
try: fm.use_nodes = True
except Exception: pass
fb = fm.node_tree.nodes.get("Principled BSDF"); fb.inputs["Base Color"].default_value = (0.2, 0.2, 0.21, 1); fb.inputs["Roughness"].default_value = 0.7
fl.data.materials.append(fm)
def area(name, loc, energy, size):
    L = bpy.data.lights.new(name, 'AREA'); L.energy = energy; L.size = size
    o = bpy.data.objects.new(name, L); S.collection.objects.link(o); o.location = loc
    d = ctr - Vector(loc); o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
k = R / 0.33
area("key", ctr + Vector((-0.9, -1.1, 1.2)) * k, 100 * k * k, 1.2 * k)
area("fill", ctr + Vector((1.2, -0.6, 0.6)) * k, 35 * k * k, 1.5 * k)
area("rim", ctr + Vector((0.3, 1.3, 1.0)) * k, 70 * k * k, 1.0 * k)
area("top", ctr + Vector((0, 0, 1.6)) * k, 25 * k * k, 2.0 * k)
cam_d = bpy.data.cameras.new("cam"); cam = bpy.data.objects.new("cam", cam_d); S.collection.objects.link(cam); S.camera = cam
aspect = 640 / 600
def shoot(name, direction, ortho, span):
    d = Vector(direction).normalized()
    cam.location = ctr + d * (R * 6)
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    cam_d.clip_end = 100
    if ortho:
        cam_d.type = 'ORTHO'; cam_d.ortho_scale = span * 1.22
    else:
        cam_d.type = 'PERSP'; cam_d.lens = 50
        cam_d.sensor_fit = 'HORIZONTAL'; cam_d.sensor_width = 36
        # fit: distance so that bounding sphere fills frame
        fov = 2 * math.atan(18 / 50)
        cam.location = ctr + d * (R / math.sin(fov / 2 / aspect) * 1.02)
    S.render.filepath = os.path.join(OUTD, name + ".png")
    bpy.ops.render.render(write_still=True)
W, Dp, H = ext.x, ext.y, ext.z
shoot("1_face", (0, -1, 0), True, max(W, H * aspect))
shoot("2_profil", (1, 0, 0), True, max(Dp, H * aspect) * 1.0 if max(Dp, H*aspect) > W*0.6 else W * 0.6)
shoot("3_dos", (0, 1, 0), True, max(W, H * aspect))
shoot("4_dessus", (0, -0.0001, 1), True, max(W, Dp * aspect))
shoot("5_trois_quarts", (-1, -1.25, 0.85), False, 0)
# Additional pose from the exported hierarchy, keeping all six comparison views.
from mathutils import Matrix
with open(os.path.join(os.path.dirname(SRC), "joints.json")) as f:
    joints = json.load(f)
if joints:
    rest = {name:S.objects[name].matrix_basis.copy() for name in joints}
    for name,j in joints.items():
        axis = Vector(tuple(float(k==j["axis"]) for k in "XYZ"))
        S.objects[name].matrix_basis = rest[name] @ Matrix.Translation(axis*j["slide_cm"]/100) @ Matrix.Rotation(math.radians(j["angle"]),4,axis)
    bpy.context.view_layer.update()
    center0 = ctr
    for_pose = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    box = [(min(v[i] for v in for_pose),max(v[i] for v in for_pose)) for i in range(3)]
    ctr = Vector([sum(x)/2 for x in box])
    shoot("7_motion", (1,-1.5,1.2), True, max((v-ctr).length for v in for_pose)*2.3)
    ctr = center0
    for name,matrix in rest.items():
        S.objects[name].matrix_basis = matrix
    bpy.context.view_layer.update()
# wireframe: clay + wire overlay
clay = bpy.data.materials.new("clay")
try: clay.use_nodes = True
except Exception: pass
cb = clay.node_tree.nodes.get("Principled BSDF"); cb.inputs["Base Color"].default_value = (0.7, 0.7, 0.7, 1); cb.inputs["Roughness"].default_value = 0.6
wm = bpy.data.materials.new("wire")
try: wm.use_nodes = True
except Exception: pass
wb = wm.node_tree.nodes.get("Principled BSDF"); wb.inputs["Base Color"].default_value = (0.02, 0.05, 0.12, 1); wb.inputs["Roughness"].default_value = 0.5
for o in meshes:
    o.data.materials.clear(); o.data.materials.append(clay)
    dup = o.copy(); dup.data = o.data.copy(); S.collection.objects.link(dup)
    dup.data.materials.clear(); dup.data.materials.append(wm)
    md = dup.modifiers.new("wf", 'WIREFRAME'); md.thickness = ext.length * 0.0012; md.use_relative_offset = False; md.use_replace = True
shoot("6_fil_de_fer", (-1, -1.25, 0.85), False, 0)
print("RENDER_DONE", json.dumps({"device": dev, "ext_cm": [round(e * 100, 2) for e in ext]}))
