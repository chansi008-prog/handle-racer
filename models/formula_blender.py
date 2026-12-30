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

def fold(r, f=1.07):
    # 위쪽 두 모서리를 살짝 밖으로 당겨 각을 세운다
    n = len(r); r = list(r); zc = (r[n // 4][2] + r[3 * n // 4][2]) / 2; cx = (r[0][0] + r[n // 2][0]) / 2
    for i in (n // 8, 3 * n // 8): x, y, z = r[i]; r[i] = (cx + (x - cx) * f, y, zc + (z - zc) * f)
    return r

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

# ---------- 몸통: 코 ~ 운전석 ~ 엔진 덮개 ----------
TUB = [(3.06, .05, .13, .21, 2.2), (2.9, .09, .13, .28, 2.4), (2.55, .13, .15, .37, 2.6), (2.15, .16, .19, .46, 2.6),
       (1.75, .19, .21, .53, 2.8), (1.35, .23, .19, .59, 3.0), (1.0, .29, .15, .64, 3.2), (0.65, .35, .12, .67, 3.4),
       (0.25, .39, .12, .67, 3.4), (-0.15, .39, .12, .66, 3.4), (-0.55, .35, .13, .69, 3.2), (-0.95, .28, .15, .66, 3.0),
       (-1.35, .2, .19, .58, 2.8), (-1.72, .13, .24, .5, 2.6), (-1.98, .09, .27, .45, 2.4)]
crease(loft('tub', [fold(ring(0, y, hw, zb, zt, 24, e, 6)) for y, hw, zb, zt, e in TUB], 'paint', ss=2), 24, (3, 9), (), 0.85)
# 운전석 구멍
sphere('cockpit', (0, 0.22, 0.655), (0.25, 0.42, 0.05), 'dark')
box('cockpit_rim', (0, 0.62, 0.68), (0.34, 0.06, 0.04), 'carbon', (0.3, 0, 0))
# 공기 흡입구(머리 뒤) + 상어 지느러미
AIR = [(-0.02, .13, .6, 1.08, 2.6), (-0.3, .16, .58, 1.04, 2.6), (-0.75, .13, .58, .9, 2.6), (-1.25, .08, .52, .72, 2.4), (-1.6, .04, .48, .6, 2.2)]
crease(loft('airbox', [fold(ring(0, y, hw, zb, zt, 16, e)) for y, hw, zb, zt, e in AIR], 'paint', ss=2), 16, (2, 6), (), 0.8)
sphere('intake', (0, 0.0, 0.97), (0.085, 0.03, 0.07), 'dark')
box('tcam', (0, -0.16, 1.0), (0.09, 0.06, 0.045), 'carbon')
prism('fin', [(-0.5, 0.95), (-0.62, 1.0), (-1.72, 0.7), (-1.62, 0.56), (-1.2, 0.66)], 'x', 0, 0.012, 'paint')

# ---------- 사이드포드 ----------
for s in (-1, 1):
    SP = [(0.98, .58, .18, .32, .56), (0.85, .6, .24, .24, .59), (0.45, .6, .26, .2, .58), (-0.05, .55, .23, .18, .52),
          (-0.55, .45, .15, .15, .46), (-0.95, .36, .09, .15, .38), (-1.25, .3, .05, .16, .3)]
    crease(loft('pod', [fold(ring(s * cx, y, hw, zb, zt, 16, 5, 1.8), 1.04) for y, cx, hw, zb, zt in SP], 'paint', ss=2), 16, (2, 6), (1,), 0.85)
    sphere('inlet', (s * 0.58, 0.99, 0.46), (0.15, 0.025, 0.07), 'dark')
    # 거울
    tube('mstalk', [(s * 0.5, 0.62, 0.56), (s * 0.58, 0.6, 0.7), (s * 0.62, 0.58, 0.76)], 0.012, 'carbon', 6)
    loft('mirror', [ring(s * 0.64, y, hw, 0.74, 0.82, 12, 3) for y, hw in ((0.66, .06), (0.6, .09), (0.53, .07))], 'paint', ss=1)
    box('mglass', (s * 0.64, 0.524, 0.78), (0.13, 0.008, 0.06), 'glass', (0, 0, 0))
    # 바닥 앞 날개판(바지보드)
    prism('barge', [(1.05, 0.11), (1.02, 0.24), (0.8, 0.27), (0.6, 0.2), (0.6, 0.11)], 'x', s * 0.86, 0.012, 'carbon')

# ---------- 바닥판 + 디퓨저 ----------
R_ = [(0.22, 1.15), (0.7, 1.05), (0.86, 0.8), (0.88, -0.9), (0.66, -1.08), (0.6, -1.95)]
outline = R_ + [(-x, y) for x, y in reversed(R_)]
prism('floor', outline, 'z', 0.1, 0.025, 'carbon')
box('diff', (0, -2.1, 0.2), (1.16, 0.4, 0.02), 'carbon', (-0.45, 0, 0))
for x in (-0.58, -0.3, 0, 0.3, 0.58):
    prism('dfin', [(-1.9, 0.11), (-2.3, 0.11), (-2.3, 0.3), (-1.9, 0.14)], 'x', x, 0.015, 'carbon')
# 기어박스 뒤 충돌 구조 + 비 올 때 등
loft('crash', [ring(0, y, hw, zb, zt, 12, 3) for y, hw, zb, zt in ((-1.9, .11, .27, .46), (-2.2, .08, .3, .43), (-2.34, .06, .32, .41))], 'carbon', ss=1)
box('rainlight', (0, -2.345, 0.365), (0.1, 0.02, 0.05), 'tail')

# ---------- 앞날개 ----------
def up(x, a): return a * sstep(0.5, 0.98, abs(x))
wing('fw_main', -0.98, 0.98, 14, lambda x: (3.16, 0.1 + up(x, 0.02), 0.34, 3), 'paint', 0.1, -0.05)
for s in (-1, 1):
    a, b = (0.2, 0.98) if s > 0 else (-0.98, -0.2)
    wing('fw_f1', a, b, 8, lambda x: (2.94, 0.17 + up(x, 0.06), 0.22, 16), 'carbon', 0.1, -0.06)
    wing('fw_f2', a, b, 8, lambda x: (2.8, 0.23 + up(x, 0.1), 0.17, 30), 'paint', 0.1, -0.06)
    prism('fw_end', [(3.18, 0.05), (3.18, 0.18), (3.05, 0.32), (2.68, 0.38), (2.55, 0.3), (2.55, 0.05)], 'x', s * 1.0, 0.02, 'paint')
    box('fw_pylon', (s * 0.1, 2.95, 0.15), (0.02, 0.18, 0.08), 'carbon')

# ---------- 뒷날개 ----------
spoon = lambda x: -0.035 * (1 - (x / 0.73) ** 2)
wing('rw_main', -0.73, 0.73, 10, lambda x: (-1.97, 0.98 + spoon(x), 0.36, 8), 'paint', 0.11, -0.06)
wing('rw_flap', -0.73, 0.73, 10, lambda x: (-2.25, 1.09 + spoon(x), 0.26, 36), 'carbon', 0.1, -0.06)
wing('beam', -0.42, 0.42, 8, lambda x: (-2.18, 0.5, 0.16, 14), 'carbon', 0.1, -0.05)
for s in (-1, 1):
    prism('rw_end', [(-1.92, 0.62), (-1.94, 1.1), (-2.03, 1.22), (-2.44, 1.25), (-2.56, 1.17), (-2.5, 0.62)], 'x', s * 0.745, 0.022, 'paint')
    prism('rw_pylon', [(-1.82, 0.45), (-2.02, 0.45), (-2.24, 0.98), (-2.08, 1.0)], 'x', s * 0.06, 0.025, 'carbon')

# ---------- 헤일로 + 운전자 ----------
for s in (-1, 1):
    tube('halo', catmull([(0, 0.66, 0.66), (0, 0.56, 0.9), (s * 0.16, 0.46, 0.965), (s * 0.27, 0.27, 0.96), (s * 0.29, 0.05, 0.93), (s * 0.3, -0.12, 0.82), (s * 0.32, -0.16, 0.66)], 4), 0.026, 'carbon', 8, 0.8)
sphere('helmet', (0, 0.17, 0.86), (0.15, 0.17, 0.15), 'helmet')
sphere('visor', (0, 0.255, 0.88), (0.115, 0.09, 0.042), 'glass')
sphere('headrest', (0, -0.02, 0.72), (0.27, 0.12, 0.07), 'paint')

# ---------- 바퀴 + 서스펜션 ----------
def wheel(x, y, R, w, s):
    ri = R * 0.66
    revolve('tire', [(ri, -w / 2), (R - .035, -w / 2), (R - .006, -w / 2 + .03), (R, -w / 2 + .07), (R, w / 2 - .07), (R - .006, w / 2 - .03), (R - .035, w / 2), (ri, w / 2)], (x, y, R), s, 'tire')
    revolve('band', [(ri + .045, w / 2 - .005), (ri + .065, w / 2 - .005), (ri + .065, w / 2 + .003), (ri + .045, w / 2 + .003)], (x, y, R), s, 'band')
    revolve('rim', [(ri + .004, w / 2 - .01), (ri + .004, -w / 2 + .01), (0.03, -w / 2 + .05), (0.03, w / 2 - .05)], (x, y, R), s, 'rim', 24)
    revolve('cover', [(ri * 0.97, w / 2 - .02), (ri * 0.55, w / 2 - .045), (0.05, w / 2 - .05), (0.05, w / 2 - .06), (ri * 0.97, w / 2 - .03)], (x, y, R), s, 'carbon', 24)
    revolve('nut', [(0.0, w / 2 - .06), (0.045, w / 2 - .06), (0.045, w / 2 - .02), (0.0, w / 2 - .02)], (x, y, R), s, 'cal', 12, False)
    box('duct', (x - s * (w / 2 + 0.06), y, R), (0.1, 0.24, 0.22), 'carbon')

for (wy, R, w) in ((1.62, 0.34, 0.36), (-1.5, 0.37, 0.46)):
    for s in (-1, 1):
        wheel(s * 1.0, wy, R, w, s)
        hx = s * (1.0 - w / 2 - 0.1)
        bx = 0.2 if wy > 0 else 0.3
        for z0, z1 in ((0.28, R - 0.08), (0.5, R + 0.1)):
            tube('arm', [(s * bx, wy + 0.28, z0), (hx, wy, z1)], 0.016, 'carbon', 6, 0.5)
            tube('arm', [(s * bx, wy - 0.28, z0), (hx, wy, z1)], 0.016, 'carbon', 6, 0.5)
        tube('push', [(s * bx * 0.9, wy + 0.05, 0.56), (hx, wy, R - 0.1)], 0.014, 'carbon', 6)
        tube('track', [(s * bx, wy - 0.12, 0.42), (hx, wy - 0.12, R)], 0.012, 'carbon', 6)

# ---------- 저장 ----------
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
tris = sum(len(o.evaluated_get(dg).to_mesh().loop_triangles) for o in col.objects if o.type == 'MESH')
print('TRIS', tris)
import collections; cc=collections.Counter()
for o in col.objects:
    if o.type=='MESH': cc[o.name.split('.')[0]]+=len(o.evaluated_get(dg).to_mesh().loop_triangles)
print('PER', cc.most_common(14))
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True, export_texcoords=False, export_normals=True, export_materials='EXPORT', export_animations=False)

if PNG:
    sc = bpy.context.scene
    for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try: sc.render.engine = eng; break
        except Exception: pass
    sc.render.resolution_x, sc.render.resolution_y = 1600, 900
    w = bpy.data.worlds.new('w'); sc.world = w
    try: w.use_nodes = True
    except Exception: pass
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.55, 0.6, 0.66, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.8
    mat('ground', '#9aa1a8', 0.8)
    box('ground', (0, 0, -0.01), (40, 40, 0.02), 'ground')
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 4; sun.rotation_euler = (0.7, 0.3, 0.9); col.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); cam.data.lens = 50; col.objects.link(cam); sc.camera = cam
    views = argv[2:] or ['front']
    for v in views:
        pos = {'front': (5.2, 5.8, 2.6), 'side': (7.5, 0, 1.2), 'rear': (-4.6, -6.2, 2.8), 'top': (0.01, 0, 11)}[v]
        cam.location = pos
        d = Vector((0, 0, 0.45)) - Vector(pos); cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = PNG.replace('.png', f'_{v}.png')
        bpy.ops.render.render(write_still=True)
print('DONE')
