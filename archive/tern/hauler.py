"""
Tern, a container hauler. An original design.

A working ship: an open truss with twelve freight boxes hung on it, a snub cab slung
under the bow and a pair of drive blocks on outriggers. Nose to +X, 6 units long.
"""
import os
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'kit.py')).read())

stage('hauler')
rnd = random.Random(9)
CAB = hull('cab', (0.36, 0.33, 0.27), (0.36, 0.07, 0.04), 3.2, lambda n: n.math('GREATER_THAN', n.noise(1.3, 1), 0.56), metal=0.35, lights=0.0)
TRUSS = hull('truss', (0.13, 0.13, 0.135), (0.2, 0.1, 0.05), 6.0, None, metal=0.8, axis='XZ', lights=0.34)
BOXES = [hull(f'box{i}', c, (0.30, 0.29, 0.27), 4.5, lambda n: n.math('GREATER_THAN', n.noise(2.2, 2), 0.60), metal=0.3, axis='XZ') for i, c in enumerate([(0.30, 0.10, 0.045), (0.07, 0.15, 0.19), (0.33, 0.24, 0.09), (0.19, 0.19, 0.18)])]
parts = []

bm = bmesh.new()
for y in (0.2, -0.2):
    for z in (0.2, -0.2):
        tube(bm, (-2.3, y, z), (2.2, y, z), 0.035, seg=8)
for i in range(16):
    x = -2.25 + i * 0.29
    for a, b in (((0.2, 0.2), (0.2, -0.2)), ((-0.2, 0.2), (-0.2, -0.2)), ((0.2, 0.2), (-0.2, 0.2)), ((0.2, -0.2), (-0.2, -0.2))):
        tube(bm, (x, *a), (x, *b), 0.018, seg=6)
        tube(bm, (x, *a), (x + 0.29, *b), 0.013, seg=6)
tube(bm, (-2.3, 0, 0), (2.2, 0, 0), 0.085, seg=14)
scatter(bm, rnd, 240, lambda: ((rnd.uniform(-2.2, 2.1), rnd.uniform(-0.1, 0.1), 0.09), (0, 0, 1)), (0.02, 0.08))
parts.append(make('truss', bm, TRUSS))

for i in range(6):
    for side in (1, -1):
        bm = bmesh.new()
        x = 1.55 - i * 0.62
        box(bm, (x, side * 0.50, 0.0), (0.56, 0.52, 0.52))
        for j in range(7):
            box(bm, (x - 0.24 + j * 0.08, side * 0.765, 0.0), (0.022, 0.02, 0.44))
            box(bm, (x - 0.24 + j * 0.08, side * 0.50, 0.265), (0.022, 0.46, 0.02))
        for dx in (-0.27, 0.27):
            box(bm, (x + dx, side * 0.50, 0), (0.035, 0.56, 0.56))
        parts.append(make('crate', bm, rnd.choice(BOXES), 0.006))

bm = bmesh.new()
loft(bm, [[(2.05, -0.36, -0.42), (2.05, 0.36, -0.42), (2.05, 0.42, -0.02), (2.05, 0.30, 0.28), (2.05, -0.30, 0.28), (2.05, -0.42, -0.02)], [(2.62, -0.34, -0.40), (2.62, 0.34, -0.40), (2.62, 0.38, -0.06), (2.62, 0.25, 0.19), (2.62, -0.25, 0.19), (2.62, -0.38, -0.06)], [(3.0, -0.20, -0.32), (3.0, 0.20, -0.32), (3.0, 0.23, -0.14), (3.0, 0.14, -0.05), (3.0, -0.14, -0.05), (3.0, -0.23, -0.14)]])
box(bm, (2.25, 0, 0.36), (0.34, 0.22, 0.18), 0.8)
for side in (1, -1):
    tube(bm, (2.1, side * 0.40, -0.16), (2.55, side * 0.38, -0.16), 0.06, 0.045, 12)
parts.append(make('cab', bm, CAB, 0.014))
bm = bmesh.new()
for i in range(5):
    box(bm, (2.79, -0.17 + i * 0.085, 0.082), (0.10, 0.062, 0.012), rot=Matrix.Rotation(math.radians(34), 4, 'Y'))
parts.append(make('panes', bm, glow('panes', (1.0, 0.78, 0.45), 4.0)))

bm = bmesh.new()
for side in (1, -1):
    box(bm, (-2.35, side * 0.38, 0), (0.34, 0.55, 0.14))
    loft(bm, [[(-1.95, side * 0.72 + a * 0.20, b * 0.20) for a, b in ((1, 0.5), (0.5, 1), (-0.5, 1), (-1, 0.5), (-1, -0.5), (-0.5, -1), (0.5, -1), (1, -0.5))], [(-2.35, side * 0.72 + a * 0.29, b * 0.30) for a, b in ((1, 0.5), (0.5, 1), (-0.5, 1), (-1, 0.5), (-1, -0.5), (-0.5, -1), (0.5, -1), (1, -0.5))], [(-2.95, side * 0.72 + a * 0.25, b * 0.26) for a, b in ((1, 0.5), (0.5, 1), (-0.5, 1), (-1, 0.5), (-1, -0.5), (-0.5, -1), (0.5, -1), (1, -0.5))]])
    scatter(bm, rnd, 120, lambda: ((rnd.uniform(-2.8, -2.1), side * 0.72 + rnd.uniform(-0.12, 0.12), 0.27), (0, 0, 1)), (0.02, 0.08))
    tube(bm, (-2.93, side * 0.72, 0), (-3.05, side * 0.72, 0), 0.20, 0.23, 20, False)
parts.append(make('drives', bm, TRUSS, 0.008))
bm = bmesh.new()
for side in (1, -1):
    tube(bm, (-2.94, side * 0.72, 0), (-2.97, side * 0.72, 0), 0.185, seg=20)
parts.append(make('burn', bm, glow('burn', (1.0, 0.62, 0.30), 8.0)))

ob = weld('hauler', parts)
studio()
if globals().get('BAKE', True):
    unwrap(ob)
    bake(ob, 1024)
    ship(ob)
