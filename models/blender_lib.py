# 핸들 레이싱 포뮬러 차 (블렌더 좌표: X 옆, Y 앞(+), Z 위)
# 사용: Blender -b -P formula.py -- out.glb preview.png
import bpy, bmesh, math, sys
from mathutils import Vector, Matrix, Euler

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else '/tmp/formula.glb'
PNG = argv[1] if len(argv) > 1 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
col = bpy.context.scene.collection

def lin(h):
    h = h.lstrip('#'); return tuple(((int(h[i:i + 2], 16) / 255) ** 2.2) for i in (0, 2, 4))

MATS = {}
def mat(name, color, rough=0.5, metal=0.0, emit=0.0):
    m = bpy.data.materials.new(name)
    try: m.use_nodes = True
    except Exception: pass
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*lin(color), 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*lin(color), 1); b.inputs['Emission Strength'].default_value = emit
    MATS[name] = m
mat('paint', '#e8402a', 0.25, 0.3)
mat('carbon', '#16191f', 0.45, 0.2)
mat('tire', '#151515', 0.85)
mat('band', '#ffd21a', 0.6)
mat('rim', '#4a4f57', 0.35, 0.8)
mat('cal', '#d8261b', 0.4)
mat('glass', '#1e2c3d', 0.08, 0.6)
mat('helmet', '#ffcc00', 0.3)
mat('tail', '#ff2a1a', 0.5, 0, 4)
mat('dark', '#07080a', 0.9)

def make(name, verts, faces, m, smooth=True, ss=0):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces); me.update()
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces: f.smooth = smooth
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); col.objects.link(o)
    me.materials.append(MATS[m])
    if ss:
        md = o.modifiers.new('ss', 'SUBSURF'); md.levels = ss; md.render_levels = ss
    return o

def sstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)

# ---------- 기본 도형 ----------
def ring(cx, y, hw, zb, zt, n=20, e=2.6, eb=None):
    zc, hh, pts = (zb + zt) / 2, (zt - zb) / 2, []
    for i in range(n):
        t = 2 * math.pi * i / n; c, s = math.cos(t), math.sin(t)
        ex = e if s >= 0 else (eb or e)
        pts.append((cx + hw * math.copysign(abs(c) ** (2 / ex), c), y, zc + hh * math.copysign(abs(s) ** (2 / ex), s)))
    return pts

def crease(o, n, lines=(), rings=(), k=0.8):
    # 로프트 몸통에 꺾이는 선: lines = 앞뒤로 긴 선(단면 점 번호), rings = 둘레 선(단면 번호)
    me = o.data; at = me.attributes.get('crease_edge') or me.attributes.new('crease_edge', 'FLOAT', 'EDGE')
    for e in me.edges:
        a, b = sorted(e.vertices)
        if a % n == b % n and b - a == n and a % n in lines: at.data[e.index].value = k
        elif a // n == b // n and a // n in rings: at.data[e.index].value = k

def sharpen(objs, deg=27):
    # 꺾인 곳은 빛이 딱 끊기게 (나머지는 매끈하게)
    for o in objs:
        if o.type == 'MESH' and o.name.split('.')[0].split('_')[0] in SHARP: o.data.set_sharp_from_angle(angle=math.radians(deg))
SHARP = {'body', 'glass', 'tub', 'airbox', 'pod'}

def loft(name, rings, m, ss=1, smooth=True):
    n = len(rings[0]); V = [p for r in rings for p in r]; F = []
    for k in range(len(rings) - 1):
        for i in range(n):
            a, b = k * n + i, k * n + (i + 1) % n
            F.append((a, b, b + n, a + n))
    F.append(tuple(range(n))[::-1]); F.append(tuple(range((len(rings) - 1) * n, len(rings) * n)))
    return make(name, V, F, m, smooth, ss)

def box(name, c, size, m, rot=(0, 0, 0), ss=0):
    M = Matrix.Translation(Vector(c)) @ Euler(rot).to_matrix().to_4x4()
    V = []
    for x in (-1, 1):
        for y in (-1, 1):
            for z in (-1, 1): V.append(M @ Vector((x * size[0] / 2, y * size[1] / 2, z * size[2] / 2)))
    F = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    return make(name, V, F, m, False, ss)

def sphere(name, c, sc, m, rot=(0, 0, 0), u=16, v=10):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=1)
    M = Matrix.Translation(Vector(c)) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*sc, 1))
    bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    o = bpy.data.objects.new(name, me); col.objects.link(o); me.materials.append(MATS[m]); return o

def prism(name, outline, axis, center, thick, m, ss=0):
    # outline: 2D 점들. axis='x'면 (y,z) 평면 모양을 x 방향 두께로
    n = len(outline); V = []
    for d in (-thick / 2, thick / 2):
        for a, b in outline:
            if axis == 'x': V.append((center + d, a, b))
            elif axis == 'z': V.append((a, b, center + d))
            else: V.append((a, center + d, b))
    F = [tuple(range(n)), tuple(range(n, 2 * n))[::-1]]
    for i in range(n): F.append((i, (i + 1) % n, n + (i + 1) % n, n + i))
    return make(name, V, F, m, False, ss)

def revolve(name, prof, c, side, m, seg=28, smooth=True):
    # prof: (r, a) 닫힌 단면, X축 둘레로 돌린다. a는 바깥쪽(+)
    V, F, n = [], [], len(prof)
    for j in range(seg):
        t = 2 * math.pi * j / seg
        for r, a in prof: V.append((c[0] + a * side, c[1] + r * math.cos(t), c[2] + r * math.sin(t)))
    for j in range(seg):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            F.append((a, b, b + ((j + 1) % seg - j) * n, a + ((j + 1) % seg - j) * n))
    return make(name, V, F, m, smooth)

def tube(name, pts, r, m, n=10, flat=1.0):
    pts = [Vector(p) for p in pts]; V, F = [], []
    up = Vector((0, 0, 1))
    for k, p in enumerate(pts):
        t = (pts[min(k + 1, len(pts) - 1)] - pts[max(k - 1, 0)]).normalized()
        if abs(t.dot(up)) > 0.95: up = Vector((1, 0, 0))
        a = t.cross(up).normalized(); b = a.cross(t).normalized()
        for i in range(n):
            th = 2 * math.pi * i / n
            V.append(p + a * (math.cos(th) * r) + b * (math.sin(th) * r * flat))
    L = len(pts)
    for k in range(L - 1):
        for i in range(n):
            a_, b_ = k * n + i, k * n + (i + 1) % n; F.append((a_, b_, b_ + n, a_ + n))
    F.append(tuple(range(n))[::-1]); F.append(tuple(range((L - 1) * n, L * n)))
    return make(name, V, F, m, True)

def catmull(P, per=8):
    P = [Vector(p) for p in P]; out = []
    for i in range(len(P) - 1):
        p0, p1, p2, p3 = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, len(P) - 1)]
        for k in range(per):
            t = k / per; t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(P[-1]); return out

def foil(t=0.12, cam=-0.05, n=7):
    up, lo = [], []
    for i in range(n + 1):
        x = (1 - math.cos(math.pi * i / n)) / 2
        yt = 5 * t * (0.2969 * math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4)
        yc = cam * 4 * x * (1 - x)
        up.append((x, yc + yt)); lo.append((x, yc - yt))
    return up[::-1] + lo[1:-1]

def wing(name, x0, x1, ns, fn, m, t=0.12, cam=-0.05):
    pr = foil(t, cam); n = len(pr); V = []
    for k in range(ns + 1):
        x = x0 + (x1 - x0) * k / ns
        yle, z, c, p = fn(x); p = math.radians(p)
        d = (-math.cos(p), math.sin(p)); nr = (math.sin(p), math.cos(p))
        for u, v in pr: V.append((x, yle + (u * d[0] + v * nr[0]) * c, z + (u * d[1] + v * nr[1]) * c))
    F = []
    for k in range(ns):
        for i in range(n):
            a, b = k * n + i, k * n + (i + 1) % n; F.append((a, b, b + n, a + n))
    F.append(tuple(range(n))[::-1]); F.append(tuple(range(ns * n, (ns + 1) * n)))
    return make(name, V, F, m, True)

mat('chrome', '#d9dee5', 0.15, 0.95)
mat('white', '#f4f4f4', 0.4)
mat('lamp', '#fff6c8', 0.2, 0, 2)
mat('plate', '#f2f2e6', 0.6)

# ---------- 도로 차용 추가 도구 ----------
def tring(y, hwb, hwt, zb, zt, n=20, e=4, eb=None, cx=0):
    zc, hh, pts = (zb + zt) / 2, (zt - zb) / 2, []
    for i in range(n):
        t = 2 * math.pi * i / n; c, s = math.cos(t), math.sin(t)
        ex = e if s >= 0 else (eb or e)
        u = math.copysign(abs(c) ** (2 / ex), c); v = math.copysign(abs(s) ** (2 / ex), s)
        pts.append((cx + u * (hwb + (hwt - hwb) * (v + 1) / 2), y, zc + v * hh))
    return pts

def apply_mods(o):
    bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); o.modifiers.clear(); o.data = me
    return o

def remove(o): bpy.data.objects.remove(o, do_unlink=True)

def boolean(o, cutter, op):
    md = o.modifiers.new('b', 'BOOLEAN'); md.operation = op; md.object = cutter; md.solver = 'EXACT'
    apply_mods(o)

def setmat(o, m):
    o.data.materials.clear(); o.data.materials.append(MATS[m])
    for p in o.data.polygons: p.material_index = 0

def patch(base, cutter, m, d=0.006):
    me = base.data.copy(); bm = bmesh.new(); bm.from_mesh(me); bm.normal_update()
    for v in bm.verts: v.co += v.normal * d
    bm.to_mesh(me); bm.free()
    p = bpy.data.objects.new(base.name + '_' + m, me); col.objects.link(p); setmat(p, m); setmat(cutter, m)
    boolean(p, cutter, 'INTERSECT'); remove(cutter); setmat(p, m)
    if not len(p.data.polygons): remove(p); return None
    return p

def revolve_ax(name, prof, c, m, axis='y', seg=28, smooth=True):
    # prof (r, a): a = 축 방향 위치. axis 'y'면 앞뒤 축
    V, F, n = [], [], len(prof)
    for j in range(seg):
        t = 2 * math.pi * j / seg
        for r, a in prof:
            if axis == 'y': V.append((c[0] + r * math.cos(t), c[1] + a, c[2] + r * math.sin(t)))
            else: V.append((c[0] + r * math.cos(t), c[1] + r * math.sin(t), c[2] + a))
    for j in range(seg):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            F.append((a, b, b + ((j + 1) % seg - j) * n, a + ((j + 1) % seg - j) * n))
    return make(name, V, F, m, smooth)

def cylx(c, r, x0, x1, m='dark', seg=32):
    return revolve('cyl', [(0, x0), (r, x0), (r, x1), (0, x1)], (0, c[1], c[2]), 1, m, seg, False)

def arches(body, wheels, xw, gap):
    for (y, R, w) in wheels:
        for s in (-1, 1):
            x0 = xw - w / 2 - 0.08
            cut = cylx((0, y, R), R + gap, -1.6, -x0) if s < 0 else cylx((0, y, R), R + gap, x0, 1.6)
            boolean(body, cut, 'DIFFERENCE'); remove(cut)

def flares(body, wheels, xw, gap, m='carbon', wid=0.1, d=0.025):
    out = []
    for (y, R, w) in wheels:
        for s in (-1, 1):
            a = R + gap
            x0, x1 = (xw - w / 2 - 0.05, 1.6)
            prof = [(a - 0.02, x0), (a + wid, x0), (a + wid, x1), (a - 0.02, x1)]
            cut = revolve('ring', prof, (0, y, R), s, m, 32, False)
            out.append(patch(body, cut, m, d))
    return out

def rot_for(dy, dz): return (math.atan2(-dy, dz), 0, 0)

def rwheel(x, y, R, w, s, spokes=5, rimK=0.68, dish=False, white=False, rim='rim', cap='chrome', face=None):
    ri = R * rimK; face = face or rim
    revolve('tire', [(ri, -w / 2), (R - .04, -w / 2), (R - .008, -w / 2 + .03), (R, -w / 2 + .06), (R, w / 2 - .06), (R - .008, w / 2 - .03), (R - .04, w / 2), (ri, w / 2)], (x, y, R), s, 'tire')
    if white: revolve('ww', [(ri + .01, w / 2 - .004), (ri + (R - ri) * .6, w / 2 - .004), (ri + (R - ri) * .6, w / 2 + .004), (ri + .01, w / 2 + .004)], (x, y, R), s, 'white', 28)
    revolve('barrel', [(ri + .004, w / 2 - .02), (ri + .004, -w / 2 + .02), (ri * .5, -w / 2 + .04), (ri * .5, w / 2 - .06)], (x, y, R), s, 'carbon', 24)
    revolve('lip', [(ri + .006, w / 2 - .03), (ri + .006, w / 2 + .002), (ri - .025, w / 2 + .002), (ri - .025, w / 2 - .03)], (x, y, R), s, face, 28)
    revolve('disc', [(0.02, w / 2 - .14), (ri * .72, w / 2 - .14), (ri * .72, w / 2 - .12), (0.02, w / 2 - .12)], (x, y, R), s, 'rim', 20, False)
    box('caliper', (x + s * (w / 2 - .13), y + ri * .45, R + ri * .45), (0.06, ri * .4, ri * .25), 'cal', (-0.78, 0, 0))
    fx = w / 2 - .02
    if dish:
        revolve('dish', [(ri - .02, fx - .02), (ri * .7, fx), (ri * .3, fx + .025), (0.0, fx + .03), (0.0, fx - .03), (ri - .02, fx - .03)], (x, y, R), s, face, 24)
        revolve('cap', [(0, fx + .03), (ri * .22, fx + .03), (ri * .22, fx + .045), (0, fx + .05)], (x, y, R), s, cap, 16)
    else:
        L = ri - .03
        for k in range(spokes):
            a = 2 * math.pi * k / spokes
            box('spoke', (x + s * (fx - .01), y + math.cos(a) * L / 2, R + math.sin(a) * L / 2), (0.03, ri * .2, L), face, (a - math.pi / 2, 0, 0))
        revolve('hub', [(0, fx - .03), (ri * .24, fx - .03), (ri * .22, fx + .01), (0, fx + .015)], (x, y, R), s, face, 16)
        revolve('cap', [(0, fx), (ri * .1, fx), (ri * .1, fx + .02), (0, fx + .022)], (x, y, R), s, cap, 12)

def mirror(x, y, z, s, size=1.0, m='paint'):
    tube('mstalk', [(x - s * 0.12 * size, y + 0.02, z - 0.06 * size), (x - s * 0.02, y, z - 0.01)], 0.014 * size, 'carbon', 6)
    loft('mirror', [tring(yy, hw, hw * .9, z - .05 * size, z + .05 * size, 12, 3, 3, x) for yy, hw in ((y + .05 * size, .05 * size), (y, .085 * size), (y - .055 * size, .075 * size))], m, ss=1)
    box('mglass', (x, y - .058 * size, z), (0.13 * size, 0.008, 0.07 * size), 'glass')

def save_and_render(views):
    sharpen(col.objects)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    tris = sum(len(o.evaluated_get(dg).to_mesh().loop_triangles) for o in col.objects if o.type == 'MESH')
    print('TRIS', tris)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True, export_texcoords=False, export_normals=True, export_materials='EXPORT', export_animations=False)
    if not PNG: return
    sc = bpy.context.scene
    for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try: sc.render.engine = eng; break
        except Exception: pass
    sc.render.resolution_x, sc.render.resolution_y = 1200, 700
    w = bpy.data.worlds.new('w'); sc.world = w
    try: w.use_nodes = True
    except Exception: pass
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.55, 0.6, 0.66, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.8
    mat('ground', '#9aa1a8', 0.8)
    box('ground', (0, 0, -0.01), (40, 40, 0.02), 'ground')
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 4; sun.rotation_euler = (0.7, 0.3, 0.9); col.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); cam.data.lens = 50; col.objects.link(cam); sc.camera = cam
    for v in views:
        pos = {'front': (5.2, 5.8, 2.6), 'side': (8.5, 0, 1.2), 'rear': (-4.6, -6.2, 2.8), 'top': (0.01, 0, 11)}[v]
        cam.location = pos
        d = Vector((0, 0, 0.6)) - Vector(pos); cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = PNG.replace('.png', f'_{v}.png')
        bpy.ops.render.render(write_still=True)
