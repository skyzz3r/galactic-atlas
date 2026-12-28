"""
Veilback, a creature of the deep dark. An original design.

A broad soft disc of a body with a rippling skirt all the way round, three keels over its
back and one long braided wake of filaments. It has no face; ports along the keels glow
when it feeds on starlight. Faces +X. The app swims it: vertex colour R is how far a point
is out on the skirt, G how far down the wake.
"""
import os
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'kit.py')).read())

stage('drifter')
rnd = random.Random(3)
def skin():
    n = Nodes('skin')
    s = n.add('ShaderNodeSeparateXYZ')
    n.put(s.inputs[0], n.pos)
    back = n.math('MULTIPLY', n.math('ADD', s.outputs['Z'], 0.12), 3.2, True)
    blot, vein = n.noise(4.2, 6), n.noise(15, 7, 0.65)
    col = n.mix(back, (0.30, 0.17, 0.12), (0.022, 0.075, 0.070))
    col = n.mix(n.ramp(blot, [(0.46, (0, 0, 0)), (0.62, (0.85, 0.85, 0.85))]), col, (0.055, 0.17, 0.13))
    col = n.mix(n.ramp(vein, [(0.50, (0, 0, 0)), (0.57, (0.55, 0.55, 0.55)), (0.64, (0, 0, 0))]), col, (0.42, 0.30, 0.13))
    n.put(n.bsdf.inputs['Base Color'], col)
    n.put(n.bsdf.inputs['Roughness'], n.math('ADD', 0.30, n.math('MULTIPLY', vein, 0.4)))
    b = n.add('ShaderNodeBump')
    b.inputs['Strength'].default_value, b.inputs['Distance'].default_value = 0.6, 0.03
    n.put(b.inputs['Height'], n.math('ADD', vein, n.math('MULTIPLY', blot, 1.6)))
    n.put(n.bsdf.inputs['Normal'], b.outputs[0])
    return n.mat
SKIN, PORT = skin(), glow('port', (1.0, 0.72, 0.28), 6.0)

# Body: polar grid, thick in the middle, feathering to a wavy hem.
bm = bmesh.new()
NR, NA = 26, 120
def surf(r, a, up):
    hem = 1.0 + 0.055 * math.sin(a * 9) + 0.03 * math.sin(a * 23 + 1)
    x, y = r * hem * math.cos(a) * 1.05, r * hem * math.sin(a) * 1.35
    thick = 0.30 * max(0.0, 1 - r ** 2.1) ** 0.8 + 0.006
    keel = sum(0.085 * math.exp(-((y - k) / 0.055) ** 2) * max(0, 1 - r * 1.12) for k in (0, 0.30, -0.30)) if up else 0
    wave = 0.075 * r ** 3 * math.sin(a * 5 + r * 3)
    return (x, y, wave + (thick + keel if up else -thick * 0.62))
grids = []
for up in (True, False):
    c = bm.verts.new(surf(0, 0, up))
    g = [[bm.verts.new(surf((i + 1) / NR, j / NA * math.tau, up)) for j in range(NA)] for i in range(NR)]
    for j in range(NA):
        bm.faces.new((c, g[0][j], g[0][(j + 1) % NA]))
        for i in range(NR - 1):
            bm.faces.new((g[i][j], g[i + 1][j], g[i + 1][(j + 1) % NA], g[i][(j + 1) % NA]))
    grids.append(g[-1])
for j in range(NA):
    bm.faces.new((grids[0][j], grids[0][(j + 1) % NA], grids[1][(j + 1) % NA], grids[1][j]))
body = make('body', bm, SKIN)

# Wake: nine filaments wound round one another.
bm = bmesh.new()
for k in range(9):
    ph, rad, ln = k / 9 * math.tau, 0.13 + 0.05 * (k % 3), 2.3 + 0.35 * (k % 4)
    rings = []
    for i in range(44):
        t = i / 43
        c = Vector((-0.86 - t * ln, math.cos(ph + t * 7) * rad * (1 - 0.35 * t) * min(1, t * 6 + 0.25), math.sin(ph + t * 7) * rad * 0.7 * (1 - 0.35 * t) * min(1, t * 6 + 0.25)))
        w = 0.030 * (1 - t) ** 0.7 + 0.004
        rings.append([c + Vector((0, math.cos(q) * w, math.sin(q) * w)) for q in (0, math.tau / 5, math.tau * 2 / 5, math.tau * 3 / 5, math.tau * 4 / 5)])
    loft(bm, rings)
wake = make('wake', bm, SKIN)

bm = bmesh.new()
for y in (0, 0.30, -0.30):
    for i in range(11):
        x = 0.62 - i * 0.125
        r = math.hypot(x / 1.05, y / 1.35)
        if r < 0.86:
            z = 0.30 * max(0.0, 1 - r ** 2.1) ** 0.8 + 0.085 * max(0, 1 - r * 1.12)
            bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=0.020 - i * 0.0007, matrix=Matrix.Translation((x, y, z)))
ports = make('ports', bm, PORT)

ob = weld('drifter', [body, wake, ports])
for p in ob.data.polygons:
    p.use_smooth = True
col = ob.data.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
for i, v in enumerate(ob.data.vertices):
    x, y, _ = v.co
    r = math.hypot(x / 1.05, y / 1.35)
    tail = max(0.0, min(1.0, (-0.86 - x) / 2.6)) if x < -0.86 and abs(y) < 0.3 else 0.0
    col.data[i].color = (0.0 if tail else min(1.0, r) ** 2.4, tail, 0, 1)
studio()
if globals().get('BAKE', True):
    unwrap(ob, 0.004)
    bake(ob, 1024)
    ship(ob)
