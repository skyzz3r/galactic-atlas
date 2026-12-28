"""The badge in metal: chiselled letters in brushed rose gold, a polished tube for a border, on black gloss.

  blender -b -P scripts/blender/logo.py -- OUT_DIR [width [pass ...]]

Reads public/logo.svg, so the shape is always the drawing's. Writes PNGs that scripts/logo-images.mjs
turns into public/img. `base` is the badge as it hangs, lit unevenly on purpose: no two letters alike,
a few edges burning, corners of the border nearly dark. `left`, `below` and `right` are the same badge
lit by one lamp only, for the title to blend as its light goes past.
"""
import os, sys
import bpy
import numpy as np
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index('--') + 1:]
out, width, only = args[0], int((args[1:] or [2048])[0]), args[2:]
W, H, PAD, U = 1535.3, 623.1, 8, 0.01   # drawing units, and metres to one of them

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_curve.svg(filepath='public/logo.svg')
curves = [o for o in bpy.data.objects if o.type == 'CURVE']
# The importer has its own idea of scale and origin. The badge is the largest: bring it to ours.
for o in curves: o.data.transform(o.matrix_world); o.matrix_world.identity()
pts = [p.co for o in curves for s in o.data.splines for p in s.bezier_points]
x0, x1, y0, y1 = min(p.x for p in pts), max(p.x for p in pts), min(p.y for p in pts), max(p.y for p in pts)
fit = Matrix.Scale(W * U / (x1 - x0), 4) @ Matrix.Translation((-(x0 + x1) / 2, -(y0 + y1) / 2, 0))
for o in curves: o.data.transform(fit)


def nodes(name):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree
    return m, t, next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED')


def add(t, kind, **inputs):
    n = t.nodes.new(kind)
    for key, v in inputs.items(): n.inputs[key.replace('_', ' ')].default_value = v
    return n


def metal(name, rough, wave, brush, edge=None):
    """Brushed: grain drawn out sideways. Wavy: nothing cast is ever quite flat, so reflections swim in it.
    `edge`: how rough the cut edges are, which are polished where the faces are satin."""
    m, t, p = nodes(name)
    p.inputs['Base Color'].default_value = (0.88, 0.57, 0.35, 1); p.inputs['Metallic'].default_value = 1
    co = add(t, 'ShaderNodeNewGeometry')
    def noise(scale, stretch, detail):
        a, n = add(t, 'ShaderNodeMapping', Scale=stretch), add(t, 'ShaderNodeTexNoise', Scale=scale, Detail=detail)
        t.links.new(co.outputs['Position'], a.inputs['Vector']); t.links.new(a.outputs['Vector'], n.inputs['Vector'])
        return next(o for o in n.outputs if o.type == 'VALUE')
    grain, cloud = noise(9, (0.3, 14, 1), 4), noise(0.4, (1, 1.2, 1), 1)
    r = add(t, 'ShaderNodeMapRange'); r.inputs['To Min'].default_value, r.inputs['To Max'].default_value = rough
    t.links.new(grain, r.inputs['Value']); t.links.new(r.outputs['Result'], p.inputs['Roughness'])
    if edge:
        xyz, flat = add(t, 'ShaderNodeSeparateXYZ'), add(t, 'ShaderNodeMapRange')
        flat.inputs['From Min'].default_value, flat.inputs['From Max'].default_value, flat.inputs['To Min'].default_value = 0.93, 0.99, edge
        t.links.new(co.outputs['True Normal'], xyz.inputs['Vector']); t.links.new(xyz.outputs['Z'], flat.inputs['Value'])
        t.links.new(r.outputs['Result'], flat.inputs['To Max']); t.links.new(flat.outputs['Result'], p.inputs['Roughness'])
    b1, b2 = add(t, 'ShaderNodeBump', Strength=brush, Distance=0.02), add(t, 'ShaderNodeBump', Strength=wave, Distance=0.6)
    t.links.new(grain, b1.inputs['Height']); t.links.new(cloud, b2.inputs['Height'])
    t.links.new(b2.outputs['Normal'], b1.inputs['Normal']); t.links.new(b1.outputs['Normal'], p.inputs['Normal'])
    return m


face, tube = metal('face', (0.33, 0.4), 0.13, 0.03, 0.17), metal('tube', (0.18, 0.22), 0.1, 0)
black, _, q = nodes('gloss')
q.inputs['Base Color'].default_value = (0.012, 0.007, 0.004, 1); q.inputs['Roughness'].default_value = 0.4; q.inputs['Specular IOR Level'].default_value = 0.1

sets = {k: bpy.data.collections.new(k) for k in ('letters', 'border', 'plate')}
# Hung by hand: each block of letters leans its own way by a degree or two, and so mirrors its own part of the room.
LEAN = [(1.6, -1.4), (-1.2, 1.0), (0.4, -2.2), (2.0, 1.6), (-1.8, -0.6), (0.8, 2.0), (-1.4, -1.8), (1.8, 0.6), (-0.6, 1.4)]
for i, o in enumerate(curves):
    c = o.data; c.materials.clear(); c.dimensions = '2D'; c.fill_mode = 'BOTH'; c.resolution_u = 24
    if o.name.startswith('badge'):
        kind = 'plate'; c.extrude = 0.02; o.location.z = -0.02; c.materials.append(black)
    elif o.name.startswith('border'):
        kind = 'border'; c.bevel_depth, c.bevel_resolution, c.offset, c.extrude = 0.115, 6, -0.115, 0; o.location.z = 0.115; c.materials.append(tube)
    else:
        # Cut into the edge, not added to it: the outline stays the drawing's.
        kind = 'letters'; c.bevel_depth, c.bevel_resolution, c.offset, c.extrude = 0.095, 0, -0.095, 0.07
        b = [p.co for s in c.splines for p in s.bezier_points]; mid = Vector(((min(p.x for p in b) + max(p.x for p in b)) / 2, (min(p.y for p in b) + max(p.y for p in b)) / 2, 0))
        ax, ay = LEAN[i % len(LEAN)]; r = np.radians
        o.matrix_world = Matrix.Translation(mid + Vector((0, 0, 0.1))) @ Matrix.Rotation(r(ax), 4, 'X') @ Matrix.Rotation(r(ay), 4, 'Y') @ Matrix.Translation(-mid)
        c.materials.append(face)
    for s in c.splines:
        s.use_smooth = kind == 'border'
        for b in s.bezier_points: b.radius = 1   # scaling the curve scaled this too, and with it the bevel
    sets[kind].objects.link(o)

cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam
cam.location = (0, 0, 40); cam.data.sensor_width = 36
cam.data.lens = 36 * 40 / ((W + PAD * 2) * U)


def lamp(at, size, power, aim=None, on=None):
    """A softbox. `on` is the only part of the badge it lights."""
    l = bpy.data.lights.new('lamp', 'AREA'); l.shape = 'RECTANGLE'; l.size, l.size_y = size; l.energy = power
    o = bpy.data.objects.new('lamp', l); scene.collection.objects.link(o); o.location = at
    o.rotation_euler = (Vector(aim or (at[0] * 0.8, at[1] * 0.8, 0)) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    if on: o.light_linking.receiver_collection = sets[on]
    return o


def glint(x, y, nx, ny, power):
    """A hot spot on one edge. x, y as in the drawing; nx, ny which way the edge faces, y down as there."""
    p, n = Vector(((x - W / 2) * U, (H / 2 - y) * U, 0.12)), Vector((nx, -ny, 0)).normalized()
    return lamp(p + n * 0.95 + Vector((0, 0, 0.1)), (0.16, 0.16), power, p, 'letters')


def studio():
    # Pools on the faces: they mirror what hangs just in front of them. Dark between.
    pools = [(-6.2, -2.6, 5, 1.5, 34), (-2.6, -3.2, 5, 1.4, 14), (1.9, -2.9, 5, 1.5, 38), (5.2, -2.2, 5.5, 1.5, 12),
             (-4.6, 1.0, 6, 1.5, 14), (-0.6, 1.7, 5.5, 1.4, 30), (3.2, 0.9, 5, 1.4, 18), (6.9, 1.6, 6, 1.5, 16)]
    # Edges: a bevel mirrors what stands level with it, so strips above, below and beside, broken up and unequal.
    level = [((-6.4, 7.6, 1.1), (1.5, 1.4), 900), ((-2.2, 7.2, 1.0), (0.8, 1.2), 240), ((1.4, 7.4, 1.2), (1.4, 1.4), 1100), ((5.2, 7.8, 1.0), (0.9, 1.2), 420), ((7.6, 6.8, 1.4), (0.8, 1.2), 700),
             ((-6.2, -7.4, 0.9), (1.2, 1.0), 200), ((-0.9, -7.2, 1.0), (1.2, 1.0), 330), ((4.4, -7.4, 0.9), (0.8, 1.0), 70),
             ((-12, -1.4, 1.0), (1.2, 1.4), 380), ((-11.5, 2.4, 1.0), (1.2, 0.9), 90), ((12, 1.6, 1.0), (1.2, 1.4), 260), ((11.6, -2.2, 1.0), (1.2, 0.9), 90)]
    burn = [(152, 528, -0.95, -0.3, 70), (330, 420, 0.95, -0.3, 40), (66, 96, -0.75, -0.65, 22), (869, 238, -0.7, 0.7, 26), (1135, 430, 0.95, -0.3, 70), (1382, 505, 1, 0.15, 40), (700, 571, 0, 1, 34), (1484, 70, 1, 0, 24), (1160, 54, 0.1, -1, 30)]
    border = [((-10.6, 0.6, 5), (5, 1.5), 1500), ((10.4, 1.4, 5), (5, 1.7), 1900), ((0.8, 6.4, 4.4), (3.0, 4), 1500), ((-1.4, -6.4, 4.4), (1.8, 4), 1300), ((6.4, -5.2, 3.4), (0.4, 0.6), 60), ((-7.6, 5.0, 3.4), (0.4, 0.6), 60)]
    return ([lamp((x, y, z), (s, s), p, on='letters') for x, y, z, s, p in pools] + [lamp(a, s, p, (a[0] * 0.55, 0, 0), 'letters') for a, s, p in level]
            + [glint(*b) for b in burn] + [lamp(a, s, p, on='border') for a, s, p in border] + [lamp((0.5, 0, 9), (6, 3), 900, on='plate')])


passes = {
    'base': studio(),
    'left': [lamp((-11, -4.5, 2), (1.8, 1.8), 700, (-3, 0, 0))],
    'below': [lamp((0, -7.5, 2), (2.6, 1.4), 700, (0, 0, 0))],
    'right': [lamp((11, -4.5, 2), (1.8, 1.8), 700, (3, 0, 0))],
}
world = bpy.data.worlds.new('w'); scene.world = world; world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs['Color'].default_value = (1, 1, 1, 1)

r = scene.render; r.engine = 'CYCLES'; r.film_transparent = True
r.resolution_x, r.resolution_y, r.resolution_percentage = width, round(width * (H + PAD * 2) / (W + PAD * 2)), 100
r.image_settings.file_format = 'OPEN_EXR'; r.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'Standard'
scene.cycles.samples = 160 if width > 1200 else 48; scene.cycles.use_denoising = True
prefs = bpy.context.preferences.addons['cycles'].preferences
for kind in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI'):
    try: prefs.compute_device_type = kind
    except TypeError: continue
    prefs.get_devices()
    if any(d.type == kind for d in prefs.devices):
        for d in prefs.devices: d.use = d.type == kind
        scene.cycles.device = 'GPU'; break


def shoot(name):
    r.filepath = f'{out}/{name}.exr'; bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(r.filepath); im.colorspace_settings.name = 'Non-Color'
    a = np.empty(len(im.pixels), np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im); os.remove(r.filepath)
    return a.reshape(r.resolution_y, r.resolution_x, 4)


def save(name, a):
    im = bpy.data.images.new(name, r.resolution_x, r.resolution_y, alpha=True); im.colorspace_settings.name = 'sRGB'
    im.pixels.foreach_set(np.clip(a, 0, 1).astype(np.float32).ravel()); im.file_format = 'PNG'; im.filepath_raw = f'{out}/{name}.png'; im.save()


def blur(a, s):
    fy, fx = np.fft.fftfreq(a.shape[0])[:, None], np.fft.rfftfreq(a.shape[1])[None]
    return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * (np.pi * s) ** 2 * (fx ** 2 + fy ** 2)), a.shape)


# The emblem this follows, measured: how much of its lettering is how light, and which colour each lightness is.
SHARE = [0, .03, .09, .18, .32, .5, .7, .85, .93, .98, .995, 1]
LIGHT = [22, 42, 52, 65, 80, 98, 122, 152, 193, 226, 241, 250]
TONES = [(0, (0, 0, 0)), (8, (11, 6, 2)), (13, (19, 12, 6)), (26, (36, 23, 12)), (38, (55, 34, 17)), (53, (75, 46, 28)), (67, (96, 59, 33)), (81, (112, 73, 42)), (101, (141, 89, 52)), (124, (165, 114, 69)), (150, (184, 143, 96)), (192, (226, 186, 138)), (226, (251, 221, 183)), (242, (255, 239, 201)), (255, (255, 250, 236))]


def grade(a, letters):
    k, l = width / (W + PAD * 2), a[..., :3] @ (0.3, 0.59, 0.11)
    l = l + 0.05 * blur(np.minimum(l, 12), 4 * k) + 0.04 * blur(np.minimum(l, 12), 16 * k)   # the shine around what burns
    seen = np.sort(blur(l, 1.7 * k)[letters > 0.5])   # as coarse as the picture that was measured
    at = np.log(seen[(np.array(SHARE) * (len(seen) - 1)).astype(int)] + 1e-4); at += np.arange(len(at)) * 1e-6
    x = np.log(l + 1e-4); v = np.interp(x, at, LIGHT)
    v = np.where(x < at[0], LIGHT[0] * np.exp((x - at[0]) * 0.6), v)
    # Past the brightest of the lettering, on towards white.
    v = np.where(x > at[-1], 255 - 5 * np.exp(-(x - at[-1])), v)
    lv, rgb = zip(*TONES); c = np.stack([np.interp(v, lv, [t[i] for t in rgb]) for i in range(3)], -1) / 255
    # And what burns, burns orange into the air around it.
    fire = np.maximum(l - seen[int(0.985 * len(seen))], 0); fire = np.minimum(fire, np.percentile(fire[letters > 0.5], 99.9)); fire /= fire.max()
    c = 1 - (1 - c) * np.exp(-(blur(fire, 3 * k) * 0.8 + blur(fire, 9 * k) * 2.2 + blur(fire, 24 * k) * 2.4)[..., None] * (1, 0.55, 0.2))
    print('light in the lettering', [int(np.percentile(blur(v, 1.7 * k)[letters > 0.5], s * 100)) for s in SHARE])
    return np.dstack([c, a[..., 3]])


def light(k):
    for name, on in passes.items():
        for l in on: l.hide_render = name != k
    bg.inputs['Strength'].default_value = 0.05 if k == 'base' else 0


for name in passes:
    if only and name not in only: continue
    light(name); a = shoot(name)
    if name == 'base':
        # Which pixels are lettering: the same view with the letters alone aglow.
        glow, t, p = nodes('glow'); p.inputs['Base Color'].default_value = (0, 0, 0, 1); p.inputs['Emission Color'].default_value = (1, 1, 1, 1); p.inputs['Emission Strength'].default_value = 1
        for o in sets['letters'].objects: o.data.materials[0] = glow
        light(None); scene.cycles.samples = 8; mask = shoot('mask')[..., 0]; scene.cycles.samples = 160 if width > 1200 else 48
        for o in sets['letters'].objects: o.data.materials[0] = face
        save(name, grade(a, mask))
    else:
        c = np.maximum(a[..., :3], 0); save(name, np.dstack([np.where(c < 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055), a[..., 3]]))
