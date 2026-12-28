"""
Halberd, a line cruiser. An original design.

Two long prows held apart by a lit trench, a humped spine carrying a sunken command deck,
swept sponsons amidships and one deep ventral fin. Graphite plate with ochre bands.
Nose to +X, 10 units long.
"""
import os
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'kit.py')).read())

stage('cruiser')
rnd = random.Random(41)

band = lambda n: n.math('MULTIPLY', n.math('GREATER_THAN', n.math('FRACT', n.math('MULTIPLY', n.math('ADD', xof(n), 7.0), 0.21)), 0.80), 1.0)
def xof(n):
    s = n.add('ShaderNodeSeparateXYZ')
    n.put(s.inputs[0], n.pos)
    return s.outputs['X']

PLATE = hull('plate', (0.185, 0.19, 0.20), (0.50, 0.27, 0.055), 2.1, band, lights=0.0)
SIDE = hull('side', (0.15, 0.155, 0.165), (0.50, 0.27, 0.055), 3.0, None, axis='XZ', lights=0.46)
GUTS = hull('guts', (0.10, 0.10, 0.105), (0.3, 0.1, 0.05), 5.0, None, metal=0.8, axis='XZ', lights=0.40)
DRIVE = glow('drive', (0.42, 0.72, 1.0), 9.0)
HOT = glow('hot', (1.0, 0.30, 0.10), 5.0)
parts = []

# -- the two prows: flat-bottomed blades, deepest amidships -------------------------
def blade(side):
    bm = bmesh.new()
    rings = []
    for x, wid, top, bot, out in [(5.0, 0.10, 0.05, -0.10, 0.34), (4.2, 0.30, 0.12, -0.20, 0.42), (2.4, 0.62, 0.27, -0.34, 0.60), (0.4, 0.95, 0.42, -0.46, 0.80), (-1.6, 1.18, 0.50, -0.52, 0.96), (-3.6, 1.22, 0.50, -0.50, 1.00), (-4.5, 1.04, 0.40, -0.40, 0.92)]:
        i, o = side * (out - wid / 2 if out - wid / 2 > 0.16 else 0.16), side * (out + wid / 2)
        rings.append([(x, i, top * 0.80), (x, (i + o) / 2, top), (x, o, top * 0.30), (x, o * 1.03, 0.0), (x, o, bot * 0.45), (x, (i + o) / 2, bot), (x, i, bot * 0.85)])
    loft(bm, rings)
    return make('blade', bm, PLATE, 0.018)
parts += [blade(1), blade(-1)]

# -- the trench between them, full of machinery and light ----------------------------
bm = bmesh.new()
box(bm, (0.1, 0, -0.06), (8.6, 0.42, 0.30))
scatter(bm, rnd, 520, lambda: ((rnd.uniform(-4.2, 4.2), rnd.uniform(-0.19, 0.19), 0.09), (0, 0, 1)), (0.03, 0.12))
scatter(bm, rnd, 260, lambda: ((rnd.uniform(-4.2, 4.2), rnd.uniform(-0.19, 0.19), -0.21), (0, 0, -1)), (0.03, 0.12))
parts.append(make('trench', bm, GUTS))
bm = bmesh.new()
for i in range(26):
    x = -3.9 + i * 0.32
    box(bm, (x, 0, 0.13), (0.035, 0.30, 0.02))
parts.append(make('trenchlight', bm, HOT))

# -- flanks: a recessed equator crowded with plant -----------------------------------
bm = bmesh.new()
def flank(side):
    def at():
        x = rnd.uniform(-4.3, 4.0)
        ks = [(5.0, 0.39), (4.2, 0.57), (2.4, 0.91), (0.4, 1.275), (-1.6, 1.55), (-3.6, 1.61), (-4.5, 1.44)]
        for (x1, y1), (x0, y0) in zip(ks, ks[1:]):
            if x0 <= x <= x1:
                y = y0 + (y1 - y0) * (x - x0) / (x1 - x0)
        z = rnd.uniform(-0.10, 0.08)
        return (x, side * y * 1.012, z), (0, side, 0)
    return at
for sd in (1, -1):
    scatter(bm, rnd, 620, flank(sd), (0.025, 0.11))
parts.append(make('flanks', bm, SIDE))

# -- spine: stepped terraces and a command deck sunk into the last one ----------------
bm = bmesh.new()
for x, l, w, z, h in [(-1.3, 5.2, 1.02, 0.46, 0.20), (-1.9, 3.7, 0.80, 0.63, 0.18), (-2.4, 2.4, 0.60, 0.79, 0.17)]:
    vs = [(x + l / 2 + 0.5, 0.12), (x + l / 2 - 0.2, w / 2), (x - l / 2, w / 2 * 1.08), (x - l / 2, -w / 2 * 1.08), (x + l / 2 - 0.2, -w / 2), (x + l / 2 + 0.5, -0.12)]
    c = Vector((x, 0, 0))
    loft(bm, [[(a, b, z - h / 2) for a, b in vs], [(x + (a - x) * 0.95, b * 0.86, z + h / 2) for a, b in vs]])
parts.append(make('spine', bm, PLATE, 0.012))
bm = bmesh.new()
for z, w, x0, x1 in [(0.47, 0.545, -3.8, 0.9), (0.64, 0.42, -3.6, -0.4), (0.80, 0.315, -3.4, -1.4)]:
    for sd in (1, -1):
        scatter(bm, rnd, 230, lambda: ((rnd.uniform(x0, x1), sd * w * 0.97, z + rnd.uniform(-0.06, 0.05)), (0, sd, 0.12)), (0.02, 0.08))
scatter(bm, rnd, 260, lambda: ((rnd.uniform(-3.5, -1.4), rnd.uniform(-0.2, 0.2), 0.875), (0, 0, 1)), (0.02, 0.085))
# The command deck: a low visor facing forward, not a tower.
loft(bm, [[(-1.32, -0.20, 0.86), (-1.32, 0.20, 0.86), (-1.95, 0.27, 0.86), (-1.95, -0.27, 0.86)], [(-1.46, -0.16, 0.98), (-1.46, 0.16, 0.98), (-1.95, 0.23, 1.02), (-1.95, -0.23, 1.02)]])
for sd in (1, -1):
    tube(bm, (-2.7, sd * 0.17, 0.86), (-3.05, sd * 0.17, 1.42), 0.018, 0.006, 8)
    tube(bm, (-2.4, sd * 0.10, 0.86), (-2.55, sd * 0.10, 1.16), 0.012, 0.006, 8)
parts.append(make('plant', bm, SIDE))
bm = bmesh.new()
for i in range(9):
    y = -0.16 + i * 0.04
    box(bm, (-1.385, y, 0.925), (0.012, 0.028, 0.030), rot=Matrix.Rotation(math.radians(-40), 4, 'Y'))
parts.append(make('visor', bm, glow('visor', (1.0, 0.82, 0.55), 5.0)))

# -- sponsons, swept back, each with three gun domes ------------------------------------
bm = bmesh.new()
for sd in (1, -1):
    loft(bm, [[(0.1, sd * 1.10, 0.05), (-2.3, sd * 1.35, 0.05), (-2.3, sd * 1.35, -0.13), (0.1, sd * 1.10, -0.13)], [(-1.8, sd * 2.45, 0.015), (-3.1, sd * 2.55, 0.015), (-3.1, sd * 2.55, -0.055), (-1.8, sd * 2.45, -0.055)]])
    for i in range(3):
        k = 0.22 + i * 0.27
        p = Vector((-0.75 - k * 1.5, sd * (1.2 + k * 1.3), 0.03))
        bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=8, radius=0.115 - i * 0.018, matrix=Matrix.Translation(p))
        for dy in (-0.035, 0.035):
            tube(bm, p + Vector((0.05, dy, 0.04)), p + Vector((0.34, dy, 0.075)), 0.011, seg=8)
parts.append(make('sponsons', bm, PLATE, 0.010))

# -- ventral fin -------------------------------------------------------------------------
bm = bmesh.new()
loft(bm, [[(0.2, 0.09, -0.36), (-3.4, 0.16, -0.42), (-3.4, -0.16, -0.42), (0.2, -0.09, -0.36)], [(-1.9, 0.025, -1.32), (-3.2, 0.05, -1.42), (-3.2, -0.05, -1.42), (-1.9, -0.025, -1.32)]])
parts.append(make('fin', bm, PLATE, 0.010))

# -- stern: a transom, two great slot drives and four small round ones -------------------------
bm = bmesh.new()
box(bm, (-4.52, 0, 0.0), (0.22, 2.55, 0.62), 0.92)
scatter(bm, rnd, 420, lambda: ((-4.63, rnd.uniform(-1.2, 1.2), rnd.uniform(-0.27, 0.25)), (-1, 0, 0)), (0.02, 0.09))
for y in (0.62, -0.62):
    for z in (0.19, -0.19):
        box(bm, (-4.80, y, z), (0.42, 0.84, 0.05))
    for e in (0.42, -0.42):
        box(bm, (-4.80, y + e, 0), (0.42, 0.05, 0.42))
    for i in range(6):
        box(bm, (-4.83, y - 0.34 + i * 0.136, 0), (0.30, 0.018, 0.36))
for y in (0.0,):
    for z in (0.16, -0.16):
        tube(bm, (-4.55, y, z), (-4.92, y, z), 0.085, 0.115, 20, False)
parts.append(make('stern', bm, GUTS))
bm = bmesh.new()
for y in (0.62, -0.62):
    box(bm, (-4.70, y, 0), (0.05, 0.78, 0.33))
for z in (0.16, -0.16):
    tube(bm, (-4.66, 0, z), (-4.70, 0, z), 0.085, seg=20)
parts.append(make('drives', bm, DRIVE))

ob = weld('cruiser', parts)
studio()
if globals().get('BAKE', True):
    unwrap(ob)
    bake(ob, 2048)
    ship(ob)
