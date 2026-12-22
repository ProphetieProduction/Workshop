"""Archi hard-surface recipes. Geometry in centimetres, Blender space in metres."""
import bpy, bmesh, json, math, os, sys
import numpy as np
from pathlib import Path
D, recipe, *options = sys.argv[sys.argv.index("--")+1:]
P = json.loads((Path(D)/"parts.json").read_text("utf8"))
STYLE = json.loads((Path(D)/"direction.json").read_text("utf8"))
C = 0.01
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene

def gpu():
    pr = bpy.context.preferences.addons['cycles'].preferences
    for t in ('OPTIX', 'CUDA'):
        try:
            pr.compute_device_type = t
            pr.get_devices()
            if any(d.type == t for d in pr.devices):
                for d in pr.devices: d.use = (d.type == t)
                S.cycles.device = 'GPU'
                return t
        except Exception:
            pass
    return 'CPU'

# ---------- materials (procedural, baked later) ----------
MATS = {}
def sock(m, name):
    return m.node_tree.nodes[name]
def mk_mat(name, color, rough, metal, rvar=0.0, bump=None, bstr=0.0, cvar=0.0):
    role = {"red_paint":"enamel", "tank_paint":"enamel", "motor_black":"graphite",
            "brushed_steel":"steel", "rim_steel":"steel", "dial_white":"ivory",
            "red_plastic":"signal"}.get(name,name)
    color = STYLE["linear_rgb"].get(role, color)
    m = bpy.data.materials.new(name)
    try: m.use_nodes = True
    except Exception: pass
    nt = m.node_tree; N = nt.nodes; L = nt.links
    N.clear()
    out = N.new("ShaderNodeOutputMaterial"); out.name = "OUT"
    b = N.new("ShaderNodeBsdfPrincipled"); b.name = "BSDF"
    em = N.new("ShaderNodeEmission"); em.name = "EMIT"
    tc = N.new("ShaderNodeTexCoord")
    mp = N.new("ShaderNodeMapping")
    L.new(tc.outputs["Object"], mp.inputs["Vector"])
    if bump == "brushed":
        mp.inputs["Scale"].default_value = (0.03, 1.0, 1.0)
    nz = N.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 400.0 if bump == "brushed" else 18.0
    nz.inputs["Detail"].default_value = 8.0
    L.new(mp.outputs["Vector"], nz.inputs["Vector"])
    rgb = N.new("ShaderNodeRGB"); rgb.outputs[0].default_value = (*color, 1.0)
    vor = None
    if bump == "hammered":
        vor = N.new("ShaderNodeTexVoronoi"); vor.inputs["Scale"].default_value = 110.0
        L.new(tc.outputs["Object"], vor.inputs["Vector"])
    # base color = color * (1 - cvar*noise)
    mix = N.new("ShaderNodeMix"); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'; mix.name = "COL"
    ins = {s.identifier: s for s in mix.inputs}
    ins["Factor_Float"].default_value = cvar
    L.new(rgb.outputs[0], ins["A_Color"])
    L.new(nz.outputs["Fac"], ins["B_Color"])
    colout = [s for s in mix.outputs if s.identifier == "Result_Color"][0]
    L.new(colout, b.inputs["Base Color"])
    mr = N.new("ShaderNodeMapRange"); mr.name = "ROUGH"
    mr.inputs["To Min"].default_value = rough - rvar; mr.inputs["To Max"].default_value = rough + rvar
    L.new(nz.outputs["Fac"], mr.inputs["Value"])
    L.new(mr.outputs["Result"], b.inputs["Roughness"])
    mv = N.new("ShaderNodeValue"); mv.name = "METAL"; mv.outputs[0].default_value = metal
    L.new(mv.outputs[0], b.inputs["Metallic"])
    bp = N.new("ShaderNodeBump"); bp.name = "BUMP"
    bp.inputs["Strength"].default_value = bstr
    bp.inputs["Distance"].default_value = 0.002
    if vor is not None:
        L.new(vor.outputs["Distance"], bp.inputs["Height"])
    else:
        L.new(nz.outputs["Fac"], bp.inputs["Height"])
    L.new(bp.outputs["Normal"], b.inputs["Normal"])
    L.new(b.outputs[0], out.inputs["Surface"])
    MATS[name] = m
    return m


# ---------- geometry helpers (inputs in cm) ----------
OBJS = []
GROUP = "Body"
JOINTS = {}

def part(name="Body", xyz=(0,0,0), axis=None, parent="Body", angle=0, slide=0):
    global GROUP
    GROUP = name
    if axis:
        JOINTS[name] = dict(pivot_cm=xyz, axis=axis, parent=parent, angle=angle, slide_cm=slide)

def link(ob, mat):
    S.collection.objects.link(ob)
    ob.data.materials.append(mat)
    ob["group_name"] = GROUP
    OBJS.append(ob)
    return ob

def bevel(ob, w, seg, angle=30):
    md = ob.modifiers.new("bev", 'BEVEL')
    md.width = w * C * STYLE["edge_scale"]; md.segments = seg
    md.limit_method = 'ANGLE'; md.angle_limit = math.radians(angle)
    return md

def box(name, x0, x1, y0, y1, z0, z1, mat, bw=0.0, seg=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x = (x0 if v.co.x < 0 else x1) * C
        v.co.y = (y0 if v.co.y < 0 else y1) * C
        v.co.z = (z0 if v.co.z < 0 else z1) * C
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = link(bpy.data.objects.new(name, me), mat)
    if bw > 0: bevel(ob, bw, seg)
    return ob

def cyl(name, r, length, loc, axis, mat, n=24, bw=0.0, seg=1):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=n, radius1=r * C, radius2=r * C, depth=length * C)
    if axis == 'X':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=__import__('mathutils').Matrix.Rotation(math.radians(90), 3, 'Y'))
    elif axis == 'Y':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=__import__('mathutils').Matrix.Rotation(math.radians(90), 3, 'X'))
    for v in bm.verts:
        v.co.x += loc[0] * C; v.co.y += loc[1] * C; v.co.z += loc[2] * C
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = link(bpy.data.objects.new(name, me), mat)
    if bw > 0: bevel(ob, bw, seg, angle=60)
    return ob

def rrect(hw, hd, r, seg=6):
    pts = []
    for cx, cy, a0 in [(hw - r, hd - r, 0), (-(hw - r), hd - r, 90), (-(hw - r), -(hd - r), 180), (hw - r, -(hd - r), 270)]:
        for i in range(seg + 1):
            a = math.radians(a0 + 90 * i / seg)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts

def prism(name, hw, hd, r, z0, z1, mat, bw, seg):
    prof = rrect(hw, hd, r)
    bm = bmesh.new()
    bot = [bm.verts.new((x * C, y * C, z0 * C)) for x, y in prof]
    top = [bm.verts.new((x * C, y * C, z1 * C)) for x, y in prof]
    n = len(prof)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((bot[i], bot[j], top[j], top[i]))
    bm.faces.new(list(reversed(bot))); bm.faces.new(top)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = link(bpy.data.objects.new(name, me), mat)
    if bw > 0: bevel(ob, bw, seg, angle=40)
    return ob

def fillet(pts, r, seg=4):
    out = [pts[0]]
    for k in range(1, len(pts) - 1):
        a, p, b = [np.array(x, float) for x in (pts[k - 1], pts[k], pts[k + 1])]
        u1 = (a - p) / np.linalg.norm(a - p); u2 = (b - p) / np.linalg.norm(b - p)
        p1 = p + u1 * r; p2 = p + u2 * r
        for i in range(seg + 1):
            t = i / seg
            q = (1 - t) ** 2 * p1 + 2 * (1 - t) * t * p + t ** 2 * p2
            out.append(tuple(q))
    out.append(pts[-1])
    return out

def tube(name, pts, r, mat, cyclic=False, res=2):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'
    cu.bevel_depth = r * C; cu.bevel_resolution = res; cu.use_fill_caps = True
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for p, (x, y, z) in zip(sp.points, pts): p.co = (x * C, y * C, z * C, 1.0)
    sp.use_cyclic_u = cyclic
    return link(bpy.data.objects.new(name, cu), mat)

def ring(name, hw, hd, r_corner, z, r, mat):
    pts = [(x, y, z) for x, y in rrect(hw, hd, r_corner, seg=6)]
    return tube(name, pts, r, mat, cyclic=True, res=1)


from mathutils import Matrix, Vector
def lathe(name, prof, axis, ctr, mat, n=32, cyclic=False, bw=0.0):
    # prof: list of (a, r) along local axis; revolved 360 deg
    bm = bmesh.new(); rings = []
    for a, r in prof:
        if r < 1e-6:
            rings.append([bm.verts.new((a, 0, 0))])
        else:
            rings.append([bm.verts.new((a, r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n))) for k in range(n)])
    pairs = list(zip(range(len(rings) - 1), range(1, len(rings))))
    if cyclic: pairs.append((len(rings) - 1, 0))
    for i, j in pairs:
        A_, B_ = rings[i], rings[j]
        for k in range(n):
            k2 = (k + 1) % n
            if len(A_) == 1: bm.faces.new((A_[0], B_[k2], B_[k]))
            elif len(B_) == 1: bm.faces.new((A_[k], A_[k2], B_[0]))
            else: bm.faces.new((A_[k], A_[k2], B_[k2], B_[k]))
    if not cyclic:
        if len(rings[0]) > 1: bm.faces.new(list(reversed(rings[0])))
        if len(rings[-1]) > 1: bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for v in bm.verts:
        a, u, w = v.co.x, v.co.y, v.co.z
        if axis == 'X': p = (a, u, w)
        elif axis == 'Y': p = (u, a, w)
        else: p = (u, w, a)
        v.co = ((p[0] + ctr[0]) * C, (p[1] + ctr[1]) * C, (p[2] + ctr[2]) * C)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = link(bpy.data.objects.new(name, me), mat)
    if bw > 0: bevel(ob, bw, 1, angle=50)
    return ob

def obox(name, hx, hy, hz, ctr, rot_axis, deg, mat, bw=0.0):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = Vector((v.co.x * 2 * hx, v.co.y * 2 * hy, v.co.z * 2 * hz))
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(deg), 3, rot_axis))
    for v in bm.verts: v.co = Vector(((v.co.x + ctr[0]) * C, (v.co.y + ctr[1]) * C, (v.co.z + ctr[2]) * C))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = link(bpy.data.objects.new(name, me), mat)
    if bw > 0: bevel(ob, bw, 1)
    return ob



def toolbox():
    RED = mk_mat("red_paint", (0.42, 0.018, 0.014), 0.36, 0.0, rvar=0.08, bump="hammered", bstr=0.10, cvar=0.10)
    CHROME = mk_mat("chrome", (0.85, 0.85, 0.87), 0.12, 1.0, rvar=0.05, bump="brushed", bstr=0.08)
    STEEL = mk_mat("brushed_steel", (0.62, 0.62, 0.64), 0.30, 1.0, rvar=0.08, bump="brushed", bstr=0.12)
    DARK = mk_mat("dark_steel", (0.22, 0.22, 0.23), 0.38, 1.0, rvar=0.06, bump="brushed", bstr=0.08)
    RUB = mk_mat("rubber", (0.022, 0.022, 0.022), 0.86, 0.0, rvar=0.05, bump=None, bstr=0.05)

    # ---------- build ----------
    F = P["feet"]; TR = P["tray"]; LD = P["lid"]; HW, HD, CR = TR["hw"], TR["hd"], TR["corner_r"]
    for sx in (-1, 1):
        for sy in (-1, 1):
            cyl("foot", F["r"], F["h"], (sx * F["x"], sy * F["y"], F["h"] / 2), 'Z', RUB, n=20, bw=F["bevel"], seg=2)
    tray = prism("tray", HW, HD, CR, TR["z0"], TR["z1"], RED, TR["bevel"], TR["bevel_seg"])
    # Open tray: leave a continuous bottom and a lip for the lid.
    wall = TR["wall"]
    cut = prism("inside", HW-wall, HD-wall, CR-wall, TR["z0"]+wall, TR["z1"]+1, RED, 0, 1)
    mod = tray.modifiers.new("inside", "BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.object = cut
    OBJS.remove(cut)
    cut.hide_render = True
    for z in P["tray_ribs"]["z"]:
        ring("rib", HW, HD, CR, z, P["tray_ribs"]["r"], RED)
    ring("rim", HW, HD, CR, P["tray_rim"]["z"], P["tray_rim"]["r"], RED)
    H = P["hinges"]
    part("Lid", (0,H["axis_y"],H["axis_z"]), "X", angle=-70)
    prism("lid", HW, HD, CR, LD["z0"], LD["z1"], RED, LD["bevel"], LD["bevel_seg"])
    for z in P["lid_rib"]["z"]:
        ring("lid_rib", HW, HD, CR, z, P["lid_rib"]["r"], RED)
    LP = P["lid_panel"]
    prism("lid_panel", HW - LP["inset"], HD - LP["inset"], 1.5, LD["z1"] - 0.05, LD["z1"] + LP["h"], RED, LP["bevel"], 2)
    CC = P["corner_caps"]
    for sx in (-1, 1):
        for sy in (-1, 1):
            x1 = sx * (HW + CC["t"]); x0 = x1 - sx * CC["sx"]
            y1 = sy * (HD + CC["t"]); y0 = y1 - sy * CC["sy"]
            for z0, z1 in ((CC["bottom_z0"], CC["bottom_z0"] + CC["sz"]), (CC["top_z1"] - CC["sz"], CC["top_z1"])):
                part("Lid" if z1 == CC["top_z1"] else "Body")
                box("cap", min(x0, x1), max(x0, x1), min(y0, y1), max(y0, y1), z0, z1, STEEL, bw=CC["bevel"], seg=3)
    H = P["hinges"]
    for x in H["x"]:
        part()
        cyl("hinge_barrel", H["r"], H["len"], (x, H["axis_y"], H["axis_z"]), 'X', DARK, n=20, bw=0.08, seg=1)
        for sgn in (-1, 1):
            cyl("hinge_pin", H["pin_r"], H["pin_len"], (x + sgn * (H["len"] / 2 + H["pin_len"] / 2), H["axis_y"], H["axis_z"]), 'X', DARK, n=12)
        box("hinge_leaf_lo", x - H["len"] / 2, x + H["len"] / 2, HD, HD + H["leaf_t"], H["leaf_lower_z"][0], H["leaf_lower_z"][1], DARK, bw=0.05, seg=1)
        part("Lid")
        box("hinge_leaf_up", x - H["len"] / 2, x + H["len"] / 2, HD, HD + H["leaf_t"], H["leaf_upper_z"][0], H["leaf_upper_z"][1], DARK, bw=0.05, seg=1)
        for k in range(3):
            part()
            cyl("rivet", 0.28, 0.2, (x - 3 + 3 * k, HD + H["leaf_t"] + 0.08, (H["leaf_lower_z"][0] + 14.9) / 2 + 0.45), 'Y', DARK, n=10)
            part("Lid")
            cyl("rivet", 0.28, 0.2, (x - 3 + 3 * k, HD + H["leaf_t"] + 0.08, 18.1), 'Y', DARK, n=10)
    LT = P["latches"]
    for i,x in enumerate(LT["x"]):
        part()
        b = LT["base"]; box("latch_base", x - b["hx"], x + b["hx"], b["y"][1], b["y"][0], b["z"][0], b["z"][1], CHROME, bw=0.08, seg=1)
        pv = LT["pivot"]
        part(f"Latch{i}", (x,pv["y"],pv["z"]), "X", angle=50)
        v = LT["lever"]; box("latch_lever", x - v["hx"], x + v["hx"], v["y"][1], v["y"][0], v["z"][0], v["z"][1], CHROME, bw=0.15, seg=2)
        l = LT["lip"]; box("latch_lip", x - l["hx"], x + l["hx"], l["y"][1], l["y"][0], l["z"][0], l["z"][1], CHROME, bw=0.1, seg=2)
        pv = LT["pivot"]; cyl("latch_pivot", pv["r"], pv["len"], (x, pv["y"], pv["z"]), 'X', CHROME, n=16)
        part("Lid")
        c = LT["catch"]; box("latch_catch", x - c["hx"], x + c["hx"], c["y"][1], c["y"][0], c["z"][0], c["z"][1], CHROME, bw=0.06, seg=1)
        hk = LT["hook"]; cyl("latch_hook", hk["r"], hk["len"], (x, hk["y"], hk["z"]), 'X', CHROME, n=12)
        part(f"Latch{i}")
        w = LT["wire"]
        tube("latch_wire", fillet([(x - w["hx"], w["y"], w["z"][0]), (x - w["hx"], w["y"], w["z"][1]), (x + w["hx"], w["y"], w["z"][1]), (x + w["hx"], w["y"], w["z"][0])], 0.4, 3), w["r"], CHROME, res=1)
    HN = P["handle"]
    zc = LD["z1"] + LP["h"] + HN["grip_r"]
    px, py, by = HN["pivot_x"], HN["pivot_y"], HN["bar_y"]
    part("Handle", (0,py,zc), "X", "Lid", angle=-85)
    tube("handle", fillet([(-px, py + 0.6, zc), (-px, by, zc), (px, by, zc), (px, py + 0.6, zc)], HN["bend_r"], 5), HN["tube_r"], CHROME, res=2)
    cyl("grip", HN["grip_r"], HN["grip_len"], (0, by, zc), 'X', RUB, n=24, bw=0.2, seg=2)
    part("Lid")
    for sx in (-1, 1):
        box("bracket", sx * px - HN["bracket_x"] / 2, sx * px + HN["bracket_x"] / 2, py - HN["bracket_y"] / 2, py + HN["bracket_y"] / 2, LD["z1"] + LP["h"] - 0.05, HN["bracket_z1"], DARK, bw=0.3, seg=2)
        cyl("bracket_pin", 0.35, HN["bracket_x"] + 0.3, (sx * px, py, zc), 'X', CHROME, n=12)



def compressor():
    PAINT = mk_mat("tank_paint", (0.44, 0.022, 0.016), 0.34, 0.0, rvar=0.06, bump="hammered", bstr=0.05, cvar=0.08)
    BLACK = mk_mat("motor_black", (0.03, 0.03, 0.033), 0.48, 0.25, rvar=0.06, bump="brushed", bstr=0.06, cvar=0.15)
    ALU = mk_mat("alu_cast", (0.70, 0.70, 0.72), 0.36, 1.0, rvar=0.06, bump=None, bstr=0.03, cvar=0.05)
    COPPER = mk_mat("copper", (0.80, 0.38, 0.20), 0.26, 1.0, rvar=0.06, bump=None, bstr=0.03, cvar=0.10)
    BRASS = mk_mat("brass", (0.80, 0.60, 0.24), 0.28, 1.0, rvar=0.06, bump=None, bstr=0.03, cvar=0.08)
    CHROME = mk_mat("chrome", (0.88, 0.88, 0.9), 0.1, 1.0, rvar=0.02, bump=None, bstr=0.0)
    DARK = mk_mat("dark_steel", (0.2, 0.2, 0.21), 0.4, 1.0, rvar=0.06, bump="brushed", bstr=0.08)
    RIM = mk_mat("rim_steel", (0.55, 0.55, 0.57), 0.35, 1.0, rvar=0.06, bump=None, bstr=0.03)
    RUB = mk_mat("rubber", (0.02, 0.02, 0.02), 0.88, 0.0, rvar=0.05, bump=None, bstr=0.05)
    DIAL = mk_mat("dial_white", (0.86, 0.86, 0.83), 0.3, 0.0, rvar=0.02)
    REDPL = mk_mat("red_plastic", (0.62, 0.02, 0.015), 0.3, 0.0, rvar=0.03)
    # ---------- build ----------
    TK = P["tank"]; R0 = TK["r"]; xa, xb = TK["cyl_x"]; TY, TZ = TK["axis_y"], TK["axis_z"]
    prof = [(xa - R0, 0.0)]
    nr = TK["cap_rings"]
    for i in range(1, nr + 1):
        t = (math.pi / 2) * i / nr
        prof.append((xa - R0 * math.cos(t), R0 * math.sin(t)))
    for i in range(nr - 1, -1, -1):
        t = (math.pi / 2) * i / nr
        prof.append((xb + R0 * math.cos(t), R0 * math.sin(t)))
    lathe("tank", prof, 'X', (0, TY, TZ), PAINT, n=TK["segments"])
    for x in TK["seam_x"]:
        pts = [(x, TY + (R0 + 0.02) * math.cos(2 * math.pi * k / 32), TZ + (R0 + 0.02) * math.sin(2 * math.pi * k / 32)) for k in range(32)]
        tube("weld_seam", pts, TK["seam_r"], PAINT, cyclic=True, res=1)
    # wheels + axle
    W = P["wheels"]; az = W["axle_z"]
    for s in (-1, 1):
        yc = s * W["y_abs"]; hw = W["tire_w"] / 2; tr = W["tire_r"]; ir = W["tire_inner_r"]
        part("WheelFront" if s < 0 else "WheelBack", (W["x"],yc,az), "Y", angle=90)
        tp = [(-hw, ir), (-hw, tr - 0.8), (-hw + 0.3, tr - 0.2), (-hw + 0.9, tr), (hw - 0.9, tr), (hw - 0.3, tr - 0.2), (hw, tr - 0.8), (hw, ir)]
        lathe("tire", tp, 'Y', (W["x"], yc, az), RUB, n=36, cyclic=True)
        rc = (W["lug_r_out"] + W["lug_r_in"]) / 2; rh = (W["lug_r_out"] - W["lug_r_in"]) / 2
        for k in range(W["lugs"]):
            a = -90 + 360 * k / W["lugs"]
            cx = W["x"] + rc * math.cos(math.radians(a)); cz = az + rc * math.sin(math.radians(a))
            obox("lug", rh, W["lug_w"] / 2, W["lug_tan"] / 2, (cx, yc, cz), 'Y', -(a), RUB)
        rim = [(-W["rim_w"] / 2, 0.0), (-W["rim_w"] / 2, W["rim_r"] - 0.6), (-W["rim_w"] / 2 + 0.4, W["rim_r"]), (W["rim_w"] / 2 - 0.4, W["rim_r"]), (W["rim_w"] / 2, W["rim_r"] - 0.6), (W["rim_w"] / 2, 0.0)]
        lathe("rim", rim, 'Y', (W["x"], yc, az), RIM, n=32)
        lathe("hub", [(-W["hub_w"] / 2, 0.0), (-W["hub_w"] / 2, W["hub_r"]), (W["hub_w"] / 2, W["hub_r"]), (W["hub_w"] / 2, 0.0)], 'Y', (W["x"], yc, az), CHROME, n=20)
        for k in range(W["nuts"]):
            a = 2 * math.pi * k / W["nuts"]
            cyl("lug_nut", W["nut_r"], 0.5, (W["x"] + W["nut_pcd"] * 2.2 * math.cos(a), yc + s * (W["rim_w"] / 2 + 0.15), az + W["nut_pcd"] * 2.2 * math.sin(a)), 'Y', CHROME, n=6)
    part()
    AX = P["axle"]
    cyl("axle", AX["r"], 2 * AX["y_abs"], (W["x"], 0, az), 'Y', DARK, n=16)
    AB = P["axle_brackets"]
    for s in (-1, 1):
        y0, y1 = sorted((s * AB["y_abs"][0], s * AB["y_abs"][1]))
        box("axle_bracket", AB["x"][0], AB["x"][1], y0, y1, AB["z"][0], AB["z"][1], PAINT, bw=0.15, seg=1)
    # front foot
    FT = P["foot"]; fx = FT["x"]
    tube("foot_leg", fillet([(fx, -FT["top_y_abs"], FT["top_z"]), (fx, -FT["bot_y_abs"], FT["bot_z"]), (fx, FT["bot_y_abs"], FT["bot_z"]), (fx, FT["top_y_abs"], FT["top_z"])], 1.5, 4), FT["tube_r"], PAINT, res=2)
    pd = FT["pad"]; box("foot_pad", pd["x"][0], pd["x"][1], pd["y"][0], pd["y"][1], pd["z"][0], pd["z"][1], RUB, bw=0.35, seg=2)
    # drain valve
    DV = P["drain_valve"]
    cyl("drain_valve", DV["r"], DV["z"][1] - DV["z"][0], (DV["x"], TY, sum(DV["z"]) / 2), 'Z', BRASS, n=6)
    part("Drain", (DV["x"], TY, DV["z"][0]), "Z", angle=45)
    wg = DV["wing"]; box("drain_wing", DV["x"] - wg["hx"], DV["x"] + wg["hx"], TY - wg["hy"], TY + wg["hy"], wg["z"][0], wg["z"][1], BRASS, bw=0.08, seg=1)
    part()
    # saddles + plate
    SD = P["saddles"]
    for x in SD["x"]:
        box("saddle", x - SD["t"] / 2, x + SD["t"] / 2, SD["y"][0], SD["y"][1], SD["z"][0], SD["z"][1], DARK, bw=0.1, seg=1)
    PL = P["plate"]; box("plate", PL["x"][0], PL["x"][1], PL["y"][0], PL["y"][1], PL["z"][0], PL["z"][1], DARK, bw=0.2, seg=2)
    # motor
    MO = P["motor"]; mx0, mx1 = MO["x"]; my, mz, mr = MO["y"], MO["z"], MO["r"]
    lathe("motor", [(mx0, 0.0), (mx0, mr), (mx1, mr), (mx1, 0.0)], 'X', (0, my, mz), BLACK, n=32)
    for xe in (mx0, mx1):
        cyl("endbell", MO["endbell_r"], MO["endbell_t"], (xe, my, mz), 'X', ALU, n=32, bw=0.25, seg=2)
    FN = MO["fins"]
    for i in range(FN["n"]):
        cyl("motor_fin", FN["r"], FN["t"], (FN["x0"] + i * FN["dx"], my, mz), 'X', BLACK, n=32)
    RB = MO["ribs"]
    for k in range(RB["n"]):
        a = 360.0 * k / RB["n"]
        if RB["skip_deg"][0] <= a <= RB["skip_deg"][1]: continue
        rc = (RB["r_in"] + RB["r_out"]) / 2
        obox("motor_rib", (RB["x"][1] - RB["x"][0]) / 2, (RB["r_out"] - RB["r_in"]) / 2, RB["tan"] / 2, (sum(RB["x"]) / 2, my + rc * math.cos(math.radians(a)), mz + rc * math.sin(math.radians(a))), 'X', a, BLACK)
    FC = MO["fan_cover"]; fx0, fx1 = FC["x"]; fr = FC["r"]
    lathe("fan_cover", [(fx0, 0.0), (fx0, fr * 0.55), (fx0 + FC["dome"] * 0.4, fr * 0.9), (fx0 + FC["dome"], fr), (fx1, fr), (fx1, 0.0)], 'X', (0, my, mz), BLACK, n=32)
    for k in range(FC["slots"]):
        a = 2 * math.pi * k / FC["slots"]
        obox("fan_slot", 0.08, 0.25, 1.3, (fx0 - 0.02, my + fr * 0.62 * math.cos(a), mz + fr * 0.62 * math.sin(a)), 'X', math.degrees(a) + 90, DARK)
    mf = MO["feet"]; box("motor_feet", mf["x"][0], mf["x"][1], mf["y"][0], mf["y"][1], mf["z"][0], mf["z"][1], BLACK, bw=0.2, seg=1)
    jb = MO["jbox"]; box("junction_box", jb["x"][0], jb["x"][1], jb["y"][0], jb["y"][1], jb["z"][0], jb["z"][1], BLACK, bw=0.3, seg=2)
    sh = MO["shaft"]; cyl("shaft", sh["r"], sh["x"][1] - sh["x"][0], (sum(sh["x"]) / 2, my, mz), 'X', ALU, n=16)
    # compressor head
    HD_ = P["head"]; ck = HD_["crank"]
    box("crankcase", ck["x"][0], ck["x"][1], ck["y"][0], ck["y"][1], ck["z"][0], ck["z"][1], ALU, bw=0.7, seg=3)
    cy = HD_["cyl"]; cyl("head_cyl", cy["r"], cy["z"][1] - cy["z"][0], (cy["x"], cy["y"], sum(cy["z"]) / 2), 'Z', ALU, n=24)
    hf = HD_["fins"]
    for i in range(hf["n"]):
        cyl("head_fin", hf["r"], hf["t"], (cy["x"], cy["y"], hf["z0"] + i * hf["dz"]), 'Z', ALU, n=24)
    cp = HD_["cap"]; box("head_cap", cp["x"][0], cp["x"][1], cp["y"][0], cp["y"][1], cp["z"][0], cp["z"][1], ALU, bw=0.5, seg=2)
    for bx in (cp["x"][0] + 1.0, cp["x"][1] - 1.0):
        for by in (cp["y"][0] + 1.0, cp["y"][1] - 1.0):
            cyl("head_bolt", HD_["bolts"]["r"], HD_["bolts"]["h"], (bx, by, cp["z"][1] + HD_["bolts"]["h"] / 2 - 0.05), 'Z', DARK, n=6)
    AF = P["air_filter"]
    cyl("air_filter", AF["r"], AF["y"][1] - AF["y"][0], (AF["x"], sum(AF["y"]) / 2, AF["z"]), 'Y', BLACK, n=24, bw=0.3, seg=2)
    cyl("air_filter_cap", AF["r"] * 0.7, AF["cap_t"], (AF["x"], AF["y"][0] - AF["cap_t"] / 2 + 0.05, AF["z"]), 'Y', ALU, n=24)
    DT = P["discharge_tube"]
    tube("discharge_tube", fillet([tuple(p) for p in DT["pts"]], DT["fillet"], 6), DT["r"], COPPER, res=2)
    CV = P["check_valve"]
    cyl("check_valve", CV["r"], CV["z"][1] - CV["z"][0], (CV["x"], CV["y"], sum(CV["z"]) / 2), 'Z', BRASS, n=6)
    cyl("check_valve_nut", CV["nut_r"], CV["nut_z"][1] - CV["nut_z"][0], (CV["x"], CV["y"], sum(CV["nut_z"]) / 2), 'Z', BRASS, n=6)
    # pressure switch, cord
    PS = P["pressure_switch"]
    box("pressure_switch", PS["x"][0], PS["x"][1], PS["y"][0], PS["y"][1], PS["z"][0], PS["z"][1], BLACK, bw=0.5, seg=2)
    part("Power", (sum(PS["x"])/2,sum(PS["y"])/2,PS["z"][1]), "Z", slide=-0.2)
    bt_ = PS["button"]; cyl("power_button", bt_["r"], bt_["h"], (sum(PS["x"]) / 2, sum(PS["y"]) / 2, PS["z"][1] + bt_["h"] / 2 - 0.1), 'Z', REDPL, n=20, bw=0.2, seg=2)
    part()
    PC = P["power_cord"]; tube("power_cord", fillet([tuple(p) for p in PC["pts"]], 1.5, 4), PC["r"], RUB, res=1)
    # manifold + gauges
    MF = P["manifold"]
    cyl("manifold", MF["r"], MF["x"][1] - MF["x"][0], (sum(MF["x"]) / 2, MF["y"], MF["z"]), 'X', CHROME, n=16)
    GA = P["gauges"]
    for gi, gx in enumerate(GA["x"]):
        gy0, gy1 = GA["body_y"]; gz = GA["z"]; gr = GA["r"]
        cyl("gauge_stem", 0.45, gz - gr - MF["z"] + 0.4, (gx, GA["stem_y"], (MF["z"] + gz - gr + 0.4) / 2), 'Z', BRASS, n=8)
        cyl("gauge_body", gr, gy1 - gy0, (gx, (gy0 + gy1) / 2, gz), 'Y', CHROME, n=32, bw=0.15, seg=2)
        cyl("gauge_dial", gr - 0.3, 0.12, (gx, GA["dial_y"] + 0.05, gz), 'Y', DIAL, n=32)
        pts = [(gx + (gr - 0.15) * math.cos(2 * math.pi * k / 32), GA["dial_y"], gz + (gr - 0.15) * math.sin(2 * math.pi * k / 32)) for k in range(32)]
        tube("gauge_bezel", pts, GA["bezel_tube_r"], CHROME, cyclic=True, res=1)
        nt = GA["ticks"]
        for k in range(nt):
            a = math.radians(225 - 270 * k / (nt - 1))
            rr = gr - 0.75
            obox("gauge_tick", 0.07, 0.03, 0.28, (gx + rr * math.cos(a), GA["dial_y"] - 0.02, gz + rr * math.sin(a)), 'Y', -(math.degrees(a) - 90), REDPL if k == nt - 1 else BLACK)
        na = GA["needle_deg"][gi]
        a = math.radians(na); L_ = gr - 0.9
        part(f"Needle{gi}", (gx,GA["dial_y"]-0.06,gz), "Y", angle=40)
        obox("gauge_needle", 0.06, 0.03, L_ / 2, (gx + L_ / 2 * math.cos(a), GA["dial_y"] - 0.06, gz + L_ / 2 * math.sin(a)), 'Y', -(na - 90), REDPL)
        part()
        cyl("gauge_pin", 0.22, 0.1, (gx, GA["dial_y"] - 0.08, gz), 'Y', BLACK, n=10)
    RG = P["regulator"]; rb = RG["block"]
    box("regulator_body", rb["x"][0], rb["x"][1], rb["y"][0], rb["y"][1], rb["z"][0], rb["z"][1], BRASS, bw=0.15, seg=1)
    part("Regulator", (RG["x"],sum(RG["knob"]["y"])/2,MF["z"]), "Y", angle=30)
    kn = RG["knob"]; cyl("regulator_knob", kn["r"], kn["y"][1] - kn["y"][0], (RG["x"], sum(kn["y"]) / 2, MF["z"]), 'Y', BLACK, n=12, bw=0.15, seg=1)
    part()
    SV = P["safety_valve"]
    cyl("safety_valve", SV["r"], SV["z"][1] - SV["z"][0], (SV["x"], MF["y"], sum(SV["z"]) / 2), 'Z', BRASS, n=12)
    cyl("safety_ring", 0.45, 0.25, (SV["x"], MF["y"], SV["z"][1] + 0.1), 'Z', BRASS, n=10)
    QC = P["quick_coupler"]
    cyl("quick_coupler", QC["r"], QC["y"][1] - QC["y"][0], (QC["x"], sum(QC["y"]) / 2, MF["z"]), 'Y', BRASS, n=6)
    cyl("coupler_collar", QC["collar_r"], 1.2, (QC["x"], QC["y"][0] + 1.0, MF["z"]), 'Y', BRASS, n=16, bw=0.15, seg=1)
    # handle
    HN = P["handle"]; ph = [tuple(p) for p in HN["pts_half"]]
    full = [(x, -y, z) for (x, y, z) in ph] + [(x, y, z) for (x, y, z) in reversed(ph)]
    tube("handle", fillet(full, HN["fillet"], 6), HN["tube_r"], CHROME, res=2)
    gx, _, gz = ph[-1]
    cyl("handle_grip", HN["grip_r"], HN["grip_len"], (gx, 0, gz), 'Y', RUB, n=24, bw=0.4, seg=2)


def assembly():
    """Custom objects share the same units, named finishes, joints and bake."""
    finishes = {role:mk_mat(role,rgb,0.32 if role!="rubber" else 0.78,
                            float(role=="steel"),rvar=0.035,cvar=0.06)
                for role,rgb in STYLE["linear_rgb"].items()}
    for j in P.get("joints",[]):
        part(j["name"],j["pivot_cm"],j["axis"],j.get("parent","Body"),
             j.get("angle",0),j.get("slide_cm",0))
    for piece in P["pieces"]:
        owner = piece.get("joint","Body")
        if owner != "Body" and owner not in JOINTS:
            raise ValueError("Unknown joint "+owner)
        part(owner)
        name = piece["name"]
        mat = finishes[piece["finish"]]
        bevel_cm = piece.get("bevel",0)
        shape = piece["shape"]
        if shape == "box":
            obj = box(name,*piece["bounds"],mat,bevel_cm,4)
            for bounds in piece.get("pockets",[]):
                cutter = box(name+"_cut",*bounds,mat)
                modifier = obj.modifiers.new("pocket","BOOLEAN")
                modifier.operation = "DIFFERENCE"
                modifier.object = cutter
                OBJS.remove(cutter)
                cutter.hide_render = True
        elif shape == "cylinder":
            cyl(name,piece["r"],piece["length"],piece["center"],piece["axis"],mat,bw=bevel_cm)
        elif shape == "tube":
            tube(name,piece["points"],piece["r"],mat)
        elif shape == "obox":
            # Rotated box, centimetres. half is the local half-size before the spin.
            # Existing box, cylinder and tube pieces never take this branch.
            half = piece["half"]
            obox(name, half[0], half[1], half[2], piece["center"], piece["axis"], piece["angle"], mat, bw=bevel_cm)
        else:
            raise ValueError("Unknown shape "+shape)



{"assembly": assembly, "toolbox": toolbox, "compressor": compressor}[recipe]()
for obj in OBJS:
    obj.select_set(True)
bpy.context.view_layer.objects.active = OBJS[0]
bpy.ops.object.convert(target='MESH')
names = ["Body", *JOINTS]
# Keep a per-face part index through the shared UV layout and texture bake.
for obj in bpy.context.selected_objects:
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    layer = bm.faces.layers.int.new("assembly")
    for f in bm.faces:
        f[layer] = names.index(obj["group_name"])
        f.smooth = True
    for edge in bm.edges:
        edge.smooth = len(edge.link_faces)==2 and edge.calc_face_angle(0) <= math.radians(35)
    bm.to_mesh(obj.data)
    bm.free()
bpy.ops.object.join()
ob = bpy.context.view_layer.objects.active
me = ob.data
coords = np.array([v.co[:] for v in me.vertices])
offset = (coords.min(0)+coords.max(0))/2
offset[2] = coords[:,2].min()
me.transform(Matrix.Translation(-Vector(offset)))
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004, scale_to_bounds=False)
bpy.ops.uv.pack_islands(rotate=True, margin=0.004)
bpy.ops.object.mode_set(mode='OBJECT')

# ---------- bake ----------
TEX = os.path.join(D, "code_textures"); os.makedirs(TEX, exist_ok=True)
S.render.engine = 'CYCLES'; dev = gpu()
S.cycles.samples = 16
S.render.bake.margin = P["bake"]["margin_px"]
R = P["bake"]["resolution"]
imgs = {}
def new_img(k, cs):
    im = bpy.data.images.new("T_Prop_" + k, R, R, alpha=False, float_buffer=False)
    im.colorspace_settings.name = cs
    imgs[k] = im
    return im
def bake():
    global fm
    for k, cs in (("BaseColor", 'sRGB'), ("Roughness", 'Non-Color'), ("Metallic", 'Non-Color'), ("Normal", 'Non-Color')):
        new_img(k, cs)
    def set_target(k):
        for m in me.materials:
            N = m.node_tree.nodes
            n = N.get("BAKE_" + k)
            if n is None:
                n = N.new("ShaderNodeTexImage"); n.name = "BAKE_" + k; n.image = imgs[k]
            for x in N: x.select = False
            n.select = True; N.active = n
    def route(src):
        for m in me.materials:
            N = m.node_tree.nodes; L = m.node_tree.links
            out = N["OUT"]; em = N["EMIT"]
            if src is None:
                L.new(N["BSDF"].outputs[0], out.inputs["Surface"])
            else:
                s = {"col": [x for x in N["COL"].outputs if x.identifier == "Result_Color"][0], "rough": N["ROUGH"].outputs["Result"], "metal": N["METAL"].outputs[0]}[src]
                L.new(s, em.inputs["Color"]); L.new(em.outputs[0], out.inputs["Surface"])
    ob.select_set(True); bpy.context.view_layer.objects.active = ob
    for k, src in (("BaseColor", "col"), ("Roughness", "rough"), ("Metallic", "metal")):
        set_target(k); route(src)
        bpy.ops.object.bake(type='EMIT', margin=P["bake"]["margin_px"], use_clear=True)
    route(None); set_target("Normal")
    bpy.ops.object.bake(type='NORMAL', normal_space='TANGENT', margin=P["bake"]["margin_px"], use_clear=True)
    # ORM image (R=AO 1, G=rough, B=metal)
    rough = np.array(imgs["Roughness"].pixels[:]).reshape(-1, 4)
    metal = np.array(imgs["Metallic"].pixels[:]).reshape(-1, 4)
    orm = np.ones_like(rough); orm[:, 1] = rough[:, 0]; orm[:, 2] = metal[:, 0]
    imo = bpy.data.images.new("T_Prop_ORM", R, R, alpha=False); imo.colorspace_settings.name = 'Non-Color'
    imo.pixels[:] = orm.ravel()
    for k, im in (("BaseColor", imgs["BaseColor"]), ("ORM", imo), ("Normal", imgs["Normal"])):
        im.filepath_raw = os.path.join(TEX, "T_Prop_" + k + ".png"); im.file_format = 'PNG'; im.save()
    # final single PBR material
    fm = bpy.data.materials.new("M_Prop")
    try: fm.use_nodes = True
    except Exception: pass
    N = fm.node_tree.nodes; L = fm.node_tree.links; N.clear()
    o = N.new("ShaderNodeOutputMaterial"); bs = N.new("ShaderNodeBsdfPrincipled"); L.new(bs.outputs[0], o.inputs["Surface"])
    def tex(k):
        im = bpy.data.images.load(os.path.join(TEX, "T_Prop_" + k + ".png")); im.colorspace_settings.name = 'sRGB' if k == "BaseColor" else 'Non-Color'
        n = N.new("ShaderNodeTexImage"); n.image = im; return n
    tb = tex("BaseColor"); L.new(tb.outputs["Color"], bs.inputs["Base Color"])
    to = tex("ORM"); sp = N.new("ShaderNodeSeparateColor"); L.new(to.outputs["Color"], sp.inputs["Color"])
    L.new(sp.outputs["Green"], bs.inputs["Roughness"]); L.new(sp.outputs["Blue"], bs.inputs["Metallic"])
    tn = tex("Normal"); nm = N.new("ShaderNodeNormalMap"); L.new(tn.outputs["Color"], nm.inputs["Color"]); L.new(nm.outputs["Normal"], bs.inputs["Normal"])
    me.materials.clear(); me.materials.append(fm)

bake()
bpy.ops.object.select_all(action='DESELECT')
parts = {}
for i,name in enumerate(names):
    bm = bmesh.new()
    bm.from_mesh(me)
    layer = bm.faces.layers.int["assembly"]
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[layer] != i], context="FACES")
    bm.faces.layers.int.remove(layer)
    bmesh.ops.triangulate(bm,faces=list(bm.faces))
    if not bm.faces:
        raise ValueError("Empty part: "+name)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(fm)
    obj = bpy.data.objects.new(name,mesh)
    S.collection.objects.link(obj)
    if i:
        j = JOINTS[name]
        pivot = Vector(j["pivot_cm"])*C - Vector(offset)
        j["pivot_m"] = list(pivot)
        mesh.transform(Matrix.Translation(-pivot))
        obj.parent = parts[j["parent"]]
        obj.location = pivot - Vector(JOINTS.get(j["parent"],{}).get("pivot_m",(0,0,0)))
        obj["axis_blender"] = j["axis"]
    parts[name] = obj
    obj.select_set(True)
bpy.context.view_layer.objects.active = parts["Body"]
bpy.context.view_layer.update()
(Path(D)/"joints.json").write_text(json.dumps(JOINTS,indent=2))
bpy.ops.export_scene.gltf(filepath=os.path.join(D,"model.glb"), export_format="GLB",use_selection=True,export_extras=True)
if "--fbx" in options:
    bpy.ops.export_scene.fbx(filepath=os.path.join(D,"model.fbx"),use_selection=True,
    apply_unit_scale=True, path_mode="COPY",embed_textures=True,mesh_smooth_type="FACE",
    use_tspace=True,add_leaf_bones=False)
