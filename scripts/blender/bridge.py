"""
The view from the watch room: ribs, header and sill round one great window. An original design.

One wide light with cut corners, its ribs raked to follow the edges of the map, a skylight
band over it and a shelf of instruments under it. Rendered twice with clear windows: by its
own lamps, and by the light of hyperspace. The app fades between the two.
"""
import os
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'kit.py')).read())

s = stage('bridge')
rnd = random.Random(20)
WALL = hull('wall', (0.060, 0.064, 0.070), (0.20, 0.025, 0.02), 1.5, None, metal=0.55, axis='XZ')
ROOF = hull('roof', (0.050, 0.053, 0.058), (0.2, 0.02, 0.02), 1.9, None, metal=0.6)
TRIM = hull('trim', (0.075, 0.080, 0.088), (0.3, 0.1, 0.05), 2.4, None, metal=0.85, axis='XZ')
DARK = hull('dark', (0.022, 0.023, 0.026), (0.1, 0.02, 0.02), 4.0, None, metal=0.3)
def machined(name, base, rough):
    """Plain dark metal, brushed: no plating, so a long smooth face does not read as masonry."""
    n = Nodes(name)
    n.put(n.bsdf.inputs['Base Color'], (*base, 1))
    n.put(n.bsdf.inputs['Metallic'], 0.92)
    n.put(n.bsdf.inputs['Roughness'], n.math('ADD', rough, n.math('MULTIPLY', n.noise(60, 3), 0.16)))
    return n.mat
STEEL = machined('steel', (0.030, 0.033, 0.040), 0.30)
def lamp(name, c, p):
    n = Nodes(name)
    n.put(n.bsdf.inputs['Base Color'], (0, 0, 0, 1))
    n.put(n.bsdf.inputs['Emission Color'], (*c, 1))
    n.put(n.bsdf.inputs['Emission Strength'], p)
    return n.mat
ICE, RED, AMBER = lamp('ice', (0.62, 0.88, 1.0), 1.5), lamp('red', (1.0, 0.045, 0.025), 1.5), lamp('amber', (1.0, 0.50, 0.16), 1.0)

def beam(bm, a, b, w, d, up=(0, 1, 0)):
    """A rectangular member from a to b, w across the view, d deep."""
    a, b = Vector(a), Vector(b)
    z = (b - a).normalized()
    y = Vector(up)
    x = y.cross(z).normalized()
    y = z.cross(x)
    m = Matrix((x, y, z)).transposed().to_4x4()
    return box(bm, (a + b) / 2, (w, d, (b - a).length), rot=m)

Y = 4.0
main = [(-2.10, 1.44), (2.10, 1.44), (2.36, 1.20), (2.92, -0.94), (2.70, -1.20), (-2.70, -1.20), (-2.92, -0.94), (-2.36, 1.20)]
bm = bmesh.new()
for (x0, z0), (x1, z1) in zip(main, main[1:] + main[:1]):
    d = Vector((x1 - x0, 0, z1 - z0)).normalized() * 0.07
    beam(bm, Vector((x0, Y, z0)) - d, Vector((x1, Y, z1)) + d, 0.17, 0.30)
make('ribs', bm, WALL, 0.022)
bm = bmesh.new()
for (x0, z0), (x1, z1) in zip(main, main[1:] + main[:1]):
    k = 0.955
    beam(bm, (x0 * k, Y - 0.02, z0 * k), (x1 * k, Y - 0.02, z1 * k), 0.035, 0.34)
make('reveal', bm, STEEL, 0.008)
# Gasket ridges run right round the opening, and catch the light one after another.
bm = bmesh.new()
for (x0, z0), (x1, z1) in zip(main, main[1:] + main[:1]):
    for j in range(5):
        beam(bm, (x0 * 0.944, Y - 0.155 + j * 0.062, z0 * 0.944), (x1 * 0.944, Y - 0.155 + j * 0.062, z1 * 0.944), 0.018, 0.020)
make('gasket', bm, STEEL, 0.004)
# Bolted brackets at every corner, and stiffeners down the ribs.
bm = bmesh.new()
for x, z in main:
    q = Matrix.Rotation(math.atan2(x, z), 4, 'Y')
    box(bm, (x * 1.01, Y - 0.19, z * 1.01), (0.24, 0.06, 0.24), rot=q)
    for i in range(6):
        t = i / 6 * math.tau
        tube(bm, (x * 1.01 + math.cos(t) * 0.082, Y - 0.255, z * 1.01 + math.sin(t) * 0.082), (x * 1.01 + math.cos(t) * 0.082, Y - 0.215, z * 1.01 + math.sin(t) * 0.082), 0.013, seg=8)
for sd in (1, -1):
    for i in range(9):
        t = (i + 0.7) / 9.6
        x, z = sd * (2.36 + 0.56 * t), 1.20 - 2.14 * t
        box(bm, (x + sd * 0.03, Y - 0.17, z), (0.15, 0.06, 0.028), rot=Matrix.Rotation(sd * math.radians(-14), 4, 'Y'))
make('brackets', bm, TRIM, 0.007)

# Side lights: the wall turns towards us and carries on past the edge of the picture.
bm = bmesh.new()
for sd in (1, -1):
    for za, zb in (((1.60, 1.60), (1.60, 1.60)), ((-1.34, -1.34), (-1.34, -1.34))):
        beam(bm, (sd * 2.35, Y - 0.05, za[0]), (sd * 3.5, 1.7, zb[1]), 0.55, 0.30, (0, 0, 1))
    beam(bm, (sd * 2.48, 3.05, 1.7), (sd * 2.62, 3.05, -1.5), 0.10, 0.22)
make('returns', bm, STEEL, 0.02)

# Header and roof: coffers, ducts and cable trays running back over our heads.
bm = bmesh.new()
box(bm, (0, Y - 0.02, 1.70), (6.6, 0.40, 0.36))
for i in range(7):
    y = 3.72 - i * 0.24
    box(bm, (0, y, 1.60), (6.6, 0.07, 0.10))
box(bm, (0, 2.6, 1.70), (6.8, 2.8, 0.10))
make('header', bm, ROOF, 0.018)
bm = bmesh.new()
for x, r in ((-1.75, 0.105), (-1.45, 0.06), (1.62, 0.085), (1.86, 0.05), (2.02, 0.05), (0.42, 0.045)):
    tube(bm, (x, 1.2, 1.56), (x, 3.9, 1.56), r, seg=20)
    for i in range(6):
        y = 2.5 + i * 0.24
        tube(bm, (x, y, 1.56), (x, y + 0.05, 1.56), r * 1.18, seg=20)
scatter(bm, rnd, 420, lambda: ((rnd.uniform(-3.1, 3.1), rnd.uniform(2.7, 3.75), 1.65), (0, 0, -1)), (0.03, 0.17))
make('ducts', bm, TRIM, 0.004)
for m, k, sz in ((ICE, 12, (0.16, 0.05)), (RED, 13, (0.05, 0.035)), (AMBER, 9, (0.04, 0.03))):
    bm = bmesh.new()
    for i in range(k):
        box(bm, (rnd.uniform(-3.0, 3.0), Y - 0.232, rnd.uniform(1.58, 1.72)), (sz[0], 0.02, sz[1]))
    make('headlamps', bm, m)
bm = bmesh.new()
for sd in (1, -1):
    beam(bm, (sd * 2.30, Y - 0.19, 1.08), (sd * 2.80, Y - 0.19, -0.86), 0.012, 0.012)
make('ribstrip', bm, lamp('strip', (0.62, 0.88, 1.0), 0.55))

# Sill: a raked shelf of keys, small screens and guarded switches.
rake = Matrix.Rotation(math.radians(38), 4, 'X')
bm = bmesh.new()
box(bm, (0, Y - 0.62, -1.40), (6.8, 0.62, 0.12), rot=rake)
box(bm, (0, Y - 0.24, -1.30), (6.8, 0.22, 0.16))
box(bm, (0, Y - 0.95, -2.05), (6.8, 0.2, 0.9))
for i in range(15):
    box(bm, (-3.15 + i * 0.45, Y - 0.64, -1.375), (0.025, 0.60, 0.05), rot=rake)
make('sill', bm, WALL, 0.012)
on = lambda x, v: Vector((x, Y - 0.62, -1.40)) + rake @ Vector((0, v, 0.075))
caps, glows, scr = bmesh.new(), {ICE: bmesh.new(), RED: bmesh.new(), AMBER: bmesh.new()}, bmesh.new()
for bay in range(14):
    x0 = -2.925 + bay * 0.45
    if bay % 3 == 1:
        box(scr, on(x0, 0.02), (0.34, 0.40, 0.012), rot=rake)
        for j in range(9):
            w = rnd.uniform(0.04, 0.24)
            box(glows[RED if rnd.random() < 0.5 else ICE], on(x0 - 0.14 + w / 2, 0.18 - j * 0.036) + rake @ Vector((0, 0, 0.008)), (w, 0.007, 0.004), rot=rake)
    else:
        # Banks of small keys with a gap down the middle; most are dark, a few answer.
        hue = rnd.choice((ICE, RED, AMBER))
        for u in range(8):
            for v in range(11):
                if v == 5:
                    continue
                p = on(x0 - 0.158 + u * 0.043 + (0.014 if u > 3 else 0), 0.255 - v * 0.049)
                box(caps, p, (0.034, 0.036, 0.020), rot=rake)
                if rnd.random() < 0.15:
                    box(glows[hue if rnd.random() < 0.7 else RED], p + rake @ Vector((0, 0, 0.011)), (0.024, 0.011, 0.004), rot=rake)
make('caps', caps, DARK, 0.004)
make('screens', scr, DARK, 0.004)
for m, g in glows.items():
    make('keys', g, m)

cam = bpy.data.objects.new('eye', bpy.data.cameras.new('eye'))
cam.data.lens, cam.data.sensor_width, cam.data.clip_start = 22, 36, 0.05
cam.rotation_euler = (math.radians(90), 0, 0)
s.collection.objects.link(cam)
s.camera = cam
w = bpy.data.worlds.get('room') or bpy.data.worlds.new('room')
w.use_nodes = True
bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
bg.inputs[0].default_value, bg.inputs[1].default_value = (0.03, 0.045, 0.07, 1), 0.35
s.world = w
def area(name, loc, rot, size, c, e):
    l = bpy.data.lights.new(name, 'AREA')
    l.shape, l.size, l.size_y, l.color, l.energy = 'RECTANGLE', size[0], size[1], c, e
    o = bpy.data.objects.new(name, l)
    o.location, o.rotation_euler = loc, [math.radians(a) for a in rot]
    o.visible_camera = False
    s.collection.objects.link(o)
    return o
galaxy = area('galaxy', (0, 7.5, -1.2), (-100, 0, 0), (6, 3), (1.0, 0.86, 0.68), 34)
fill = area('fill', (0, 0.2, 1.7), (38, 0, 0), (4, 0.5), (0.62, 0.80, 1.0), 22)
alarm = [area('alarm', (sd * 2.7, 1.6, 1.6), (30, sd * 30, 0), (0.4, 0.4), (1.0, 0.10, 0.05), 11) for sd in (1, -1)]
jump = area('jump', (0, 6.2, 0.1), (-90, 0, 0), (5, 3), (0.25, 0.55, 1.0), 0)

s.render.film_transparent = True
s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = 2560, 1440, 100
s.render.image_settings.file_format, s.render.image_settings.color_mode = 'PNG', 'RGBA'
s.view_settings.view_transform = 'AgX'
s.cycles.use_denoising = True
def shoot(file, samples):
    s.cycles.samples = samples
    s.render.filepath = os.path.join(ROOT, 'scripts', 'blender', 'out', file)
    bpy.ops.render.render(write_still=True)
def by_lamps():
    galaxy.data.energy, fill.data.energy, jump.data.energy = 34, 22, 0
def by_hyperspace():
    galaxy.data.energy, fill.data.energy, jump.data.energy = 0, 5, 260
if globals().get('BAKE', True):
    by_lamps(); shoot('bridge.png', 160)
    by_hyperspace(); shoot('bridge-jump.png', 160)
    by_lamps()
print('bridge ready')
