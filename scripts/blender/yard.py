"""
One bay of an orbital shipyard, a twenty-fourth of the ring. An original design.

Bent to radius 1 round the Y-up axis of the app (Z here), so 24 copies close the circle.
"""
import os
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'kit.py')).read())

stage('yard')
rnd = random.Random(12)
PLATE = hull('plate', (0.27, 0.265, 0.25), (0.42, 0.13, 0.04), 60, lambda n: n.math('GREATER_THAN', n.noise(22, 1), 0.60), metal=0.45, lights=0.42)
IRON = hull('iron', (0.12, 0.12, 0.125), (0.2, 0.1, 0.05), 90, None, metal=0.8, axis='XZ', lights=0.30)
A = math.tau / 24
P = lambda a, r, z: Vector((math.cos(a) * r, math.sin(a) * r, z))
parts = []

bm = bmesh.new()
n = 8
rails = [(0.985, 0.012), (0.985, -0.012), (1.015, 0.012), (1.015, -0.012)]
for r, z in rails:
    for i in range(n):
        tube(bm, P(-A / 2 + A * i / n, r, z), P(-A / 2 + A * (i + 1) / n, r, z), 0.0028, seg=6)
for i in range(n):
    a, b = -A / 2 + A * i / n, -A / 2 + A * (i + 1) / n
    for (r0, z0), (r1, z1) in ((rails[0], rails[1]), (rails[2], rails[3]), (rails[0], rails[2]), (rails[1], rails[3])):
        tube(bm, P(a, r0, z0), P(a, r1, z1), 0.0018, seg=5)
        tube(bm, P(a, r0, z0), P(b, r1, z1), 0.0012, seg=5)
# Slip arms reaching outwards, ribbed like a cradle.
for a in (-A * 0.30, A * 0.02):
    for z in (0.020, -0.020):
        tube(bm, P(a, 1.015, z * 0.6), P(a, 1.135, z), 0.0030, 0.0018, 6)
        tube(bm, P(a + A * 0.26, 1.015, z * 0.6), P(a + A * 0.26, 1.135, z), 0.0030, 0.0018, 6)
        for k in range(5):
            r = 1.035 + k * 0.022
            tube(bm, P(a, r, z), P(a + A * 0.26, r, z), 0.0013, seg=5)
parts.append(make('truss', bm, IRON))

bm = bmesh.new()
for i in range(9):
    a = -A / 2 + A * (i + 0.5) / 9
    q = Matrix.Rotation(a, 4, 'Z')
    s = (rnd.uniform(0.016, 0.026), 0.024, rnd.uniform(0.012, 0.030))
    box(bm, P(a, 1.0, 0), s, rot=q)
    if rnd.random() < 0.6:
        tube(bm, P(a, 1.0, s[2] / 2), P(a, 1.0, s[2] / 2 + rnd.uniform(0.012, 0.045)), 0.0045, 0.0030, 8)
    if rnd.random() < 0.5:
        box(bm, P(a, 1.0, -s[2] / 2 - 0.012), (0.010, 0.012, 0.024), 0.7, rot=q)
parts.append(make('blocks', bm, PLATE, 0.0008))
# A hull on the slip, half plated: ribs aft, skin forward.
bm = bmesh.new()
a = -A * 0.17
q = Matrix.Rotation(a, 4, 'Z')
for k in range(8):
    w = 0.011 * math.sin((k + 1.2) / 9.5 * math.pi) + 0.002
    c = 1.040 + k * 0.012
    ring = [P(a, c, 0) + q @ Vector((0, math.cos(t) * w * 1.3, math.sin(t) * w)) for t in [i / 8 * math.tau for i in range(8)]]
    for u, v in zip(ring, ring[1:] + ring[:1]):
        tube(bm, u, v, 0.0007, seg=4)
loft(bm, [[P(a, c, 0) + q @ Vector((0, math.cos(t) * w * 1.3, math.sin(t) * w)) for t in [i / 8 * math.tau for i in range(8)]] for c, w in ((1.085, 0.0128), (1.105, 0.0112), (1.128, 0.003))])
parts.append(make('hullform', bm, IRON))

ob = weld('yard', parts)
studio()
if globals().get('BAKE', True):
    unwrap(ob, 0.003)
    bake(ob, 1024)
    for x in bpy.context.scene.objects:
        x.select_set(x is ob)
    f = os.path.join(OUT, 'yard.glb')   # exported at true size: the ring has radius 1
    bpy.ops.export_scene.gltf(filepath=f, export_format='GLB', use_selection=True, export_yup=True, export_image_format='JPEG', export_image_quality=80, export_animations=False)
    print('wrote', f, os.path.getsize(f) // 1024, 'KB')
