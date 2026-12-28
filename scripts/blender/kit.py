"""
Shared tools for the fleet: hull building, plating materials, texture baking, export.

Everything here is an original design. Run a model script inside Blender (or through the
Blender MCP) with:  exec(open(path).read(), {'__file__': path, '__name__': '__main__'})
"""
import bpy, bmesh, math, os, random
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'models')


def stage(name):
    """A clean scene of our own, so whatever else is open in Blender stays untouched."""
    s = bpy.data.scenes.get('SWGalaxyMap') or bpy.data.scenes.new('SWGalaxyMap')
    bpy.context.window.scene = s
    for o in list(s.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    s.render.engine = 'CYCLES'
    p = bpy.context.preferences.addons['cycles'].preferences
    p.compute_device_type = 'OPTIX'
    p.refresh_devices()
    for d in p.devices:
        d.use = d.type == 'OPTIX'
    s.cycles.device = 'GPU'
    return s


# -- building ---------------------------------------------------------------------

def box(bm, c, s, taper=1.0, rot=None):
    m = Matrix.Translation(c) @ (rot or Matrix()) @ Matrix.Diagonal((*s, 1))
    g = bmesh.ops.create_cube(bm, size=1, matrix=m)
    if taper != 1.0:
        for v in g['verts']:
            if (v.co - Vector(c)).z > 0:
                v.co.x = c[0] + (v.co.x - c[0]) * taper
                v.co.y = c[1] + (v.co.y - c[1]) * taper
    return g['verts']


def tube(bm, a, b, r0, r1=None, seg=24, caps=True):
    a, b = Vector(a), Vector(b)
    d = b - a
    m = Matrix.Translation((a + b) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    return bmesh.ops.create_cone(bm, cap_ends=caps, segments=seg, radius1=r0, radius2=r0 if r1 is None else r1, depth=d.length, matrix=m)['verts']


def loft(bm, rings, cap=True):
    """Skin a list of equal-length closed outlines."""
    vs = [[bm.verts.new(p) for p in r] for r in rings]
    n = len(vs[0])
    for a, b in zip(vs, vs[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    if cap:
        bm.faces.new(vs[0][::-1])
        bm.faces.new(vs[-1])
    return vs


def scatter(bm, rnd, n, place, size, lift=0.5):
    """Machinery: many small boxes seated on a surface. place() gives (point, normal)."""
    for _ in range(n):
        p, nrm = place()
        s = [rnd.uniform(*size) for _ in range(2)] + [rnd.uniform(size[0] * 0.4, size[1] * 0.6)]
        if rnd.random() < 0.3:
            s[0] *= 2.6
        q = Vector(nrm).to_track_quat('Z', 'Y').to_matrix().to_4x4()
        box(bm, Vector(p) + Vector(nrm) * s[2] * lift * 0.6, s, rot=q)


def make(name, bm, mat, bevel=0.0):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    me.materials.append(mat)
    if bevel:
        b = o.modifiers.new('bevel', 'BEVEL')
        b.width, b.segments, b.limit_method, b.angle_limit = bevel, 1, 'ANGLE', math.radians(35)
    return o


# -- materials ----------------------------------------------------------------------

class Nodes:
    def __init__(self, name):
        self.mat = bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.t = self.mat.node_tree
        self.bsdf = next(n for n in self.t.nodes if n.type == 'BSDF_PRINCIPLED')
        self.pos = self.add('ShaderNodeTexCoord').outputs['Object']

    def add(self, kind, **kw):
        n = self.t.nodes.new(kind)
        for k, v in kw.items():
            setattr(n, k, v)
        return n

    def put(self, socket, v):
        if isinstance(v, bpy.types.NodeSocket):
            self.t.links.new(v, socket)
        else:
            socket.default_value = v

    def math(self, op, a, b=0.0, clamp=False):
        n = self.add('ShaderNodeMath', operation=op, use_clamp=clamp)
        self.put(n.inputs[0], a)
        self.put(n.inputs[1], b)
        return n.outputs[0]

    def noise(self, scale, detail=5, rough=0.55):
        n = self.add('ShaderNodeTexNoise')
        self.put(n.inputs['Vector'], self.pos)
        n.inputs['Scale'].default_value, n.inputs['Detail'].default_value, n.inputs['Roughness'].default_value = scale, detail, rough
        return n.outputs['Fac']

    def ramp(self, v, stops):
        n = self.add('ShaderNodeValToRGB')
        self.put(n.inputs[0], v)
        e = n.color_ramp.elements
        while len(e) < len(stops):
            e.new(0.5)
        for el, (p, c) in zip(e, stops):
            el.position, el.color = p, (*c, 1) if len(c) == 3 else c
        return n.outputs['Color']

    def mix(self, f, a, b, mode='MIX'):
        n = self.add('ShaderNodeMix', data_type='RGBA', blend_type=mode)
        i = [s for s in n.inputs if s.enabled]
        self.put(i[0], f)
        self.put(i[1], (*a, 1) if isinstance(a, tuple) and len(a) == 3 else a)
        self.put(i[2], (*b, 1) if isinstance(b, tuple) and len(b) == 3 else b)
        return next(s for s in n.outputs if s.enabled)

    def plates(self, scale, axis='XY'):
        """Hull plating: (seam mask, a random value for each plate)."""
        sep = self.add('ShaderNodeSeparateXYZ')
        self.put(sep.inputs[0], self.pos)
        com = self.add('ShaderNodeCombineXYZ')
        for i, a in enumerate(axis):
            self.put(com.inputs[i], sep.outputs[a])
        b = self.add('ShaderNodeTexBrick', offset=0.37, offset_frequency=3, squash=1.9, squash_frequency=2)
        self.put(b.inputs['Vector'], com.outputs[0])
        b.inputs['Scale'].default_value = scale
        b.inputs['Mortar Size'].default_value, b.inputs['Mortar Smooth'].default_value = 0.0085, 0.25
        b.inputs['Brick Width'].default_value, b.inputs['Row Height'].default_value = 0.83, 0.31
        b.inputs['Color1'].default_value, b.inputs['Color2'].default_value = (0, 0, 0, 1), (1, 1, 1, 1)
        return b.outputs['Fac'], b.outputs['Color']


def hull(name, base, mark, scale=6.0, mark_at=None, metal=0.55, axis='XY', lights=0.0):
    """Painted plate over metal: seams, mismatched panels, streaks, chipped edges, lit ports."""
    n = Nodes(name)
    s1, r1 = n.plates(scale, axis)
    s2, r2 = n.plates(scale * 3.7, axis)
    grime, fine = n.noise(3.2, 7), n.noise(42, 4)
    dark = tuple(c * 0.52 for c in base)
    col = n.mix(n.math('MULTIPLY', r1, 0.55), base, dark)
    col = n.mix(n.math('MULTIPLY', r2, 0.28), col, tuple(min(1, c * 1.35) for c in base))
    if mark_at:
        col = n.mix(n.math('MULTIPLY', mark_at(n), n.math('GREATER_THAN', n.noise(9, 3), 0.40)), col, mark)
    geo = n.add('ShaderNodeNewGeometry')
    edge = n.ramp(geo.outputs['Pointiness'], [(0.505, (0, 0, 0)), (0.56, (1, 1, 1))])
    col = n.mix(n.math('MULTIPLY', edge, 0.5), col, (0.42, 0.41, 0.39))
    col = n.mix(n.ramp(grime, [(0.42, (0, 0, 0)), (0.75, (0.62, 0.62, 0.62))]), col, tuple(c * 0.28 for c in base))
    seams = n.math('MAXIMUM', s1, n.math('MULTIPLY', s2, 0.55))
    col = n.mix(n.math('MULTIPLY', seams, 0.72), col, (0.02, 0.02, 0.023))
    n.put(n.bsdf.inputs['Base Color'], col)
    n.put(n.bsdf.inputs['Metallic'], metal)
    n.put(n.bsdf.inputs['Roughness'], n.math('ADD', 0.34, n.math('MULTIPLY', fine, 0.42)))
    h = n.math('SUBTRACT', n.math('ADD', n.math('MULTIPLY', r1, 0.35), n.math('MULTIPLY', r2, 0.22)), n.math('MULTIPLY', seams, 0.9))
    bump = n.add('ShaderNodeBump')
    bump.inputs['Strength'].default_value, bump.inputs['Distance'].default_value = 0.55, 0.012
    n.put(bump.inputs['Height'], h)
    n.put(n.bsdf.inputs['Normal'], bump.outputs[0])
    if lights:
        v = n.add('ShaderNodeTexVoronoi', feature='F1')
        n.put(v.inputs['Vector'], n.pos)
        v.inputs['Scale'].default_value = scale * 9
        dot = n.math('LESS_THAN', v.outputs['Distance'], 0.13)
        lit = n.math('MULTIPLY', dot, n.math('GREATER_THAN', n.noise(11, 2), 1 - lights))
        n.put(n.bsdf.inputs['Emission Color'], (1.0, 0.80, 0.52, 1))
        n.put(n.bsdf.inputs['Emission Strength'], lit)
    return n.mat


def glow(name, color, strength=1.0):
    """Bakes at its true colour: an 8-bit map clips anything brighter to white, so the app adds the power."""
    n = Nodes(name)
    n.put(n.bsdf.inputs['Base Color'], (0.01, 0.01, 0.01, 1))
    n.put(n.bsdf.inputs['Emission Color'], (*color, 1))
    n.put(n.bsdf.inputs['Emission Strength'], min(strength, 1.0))
    return n.mat


# -- finishing ------------------------------------------------------------------------

def weld(name, objs):
    """Apply modifiers and join into one mesh with one UV layout."""
    for o in bpy.context.scene.objects:
        o.select_set(o in objs)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    t = o.modifiers.new('tri', 'TRIANGULATE')
    bpy.ops.object.modifier_apply(modifier=t.name)
    print(name, len(o.data.polygons), 'triangles')
    return o


def unwrap(o, margin=0.002):
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=margin, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')


def bake(o, size=2048, samples=12):
    """Bake every procedural material on `o` down to four images and one plain material."""
    s = bpy.context.scene
    s.cycles.samples, s.render.bake.margin = samples, 6
    mats, img = [m for m in o.data.materials], {}
    for kind, data in (('color', False), ('ao', True), ('normal', True), ('rough', True), ('emit', False)):
        im = bpy.data.images.new(f'{o.name}_{kind}', size, size, alpha=False)
        im.colorspace_settings.name = 'Non-Color' if data else 'sRGB'
        img[kind] = im
    metal = {}
    for m in mats:
        b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        metal[m.name] = b.inputs['Metallic'].default_value
    for kind, typ in (('color', 'DIFFUSE'), ('ao', 'AO'), ('normal', 'NORMAL'), ('rough', 'ROUGHNESS'), ('emit', 'EMIT')):
        for m in mats:
            t = m.node_tree
            n = t.nodes.get('bake') or t.nodes.new('ShaderNodeTexImage')
            n.name, n.image = 'bake', img[kind]
            t.nodes.active = n
            # Diffuse colour of a metal is black, so the metal is switched off while it bakes.
            b = next(x for x in t.nodes if x.type == 'BSDF_PRINCIPLED')
            b.inputs['Metallic'].default_value = 0.0 if kind == 'color' else metal[m.name]
        kw = {'pass_filter': {'COLOR'}} if kind == 'color' else {}
        s.cycles.samples = 48 if kind == 'ao' else samples
        bpy.ops.object.bake(type=typ, **kw)
    finish(o, img, max(metal.values()))


def finish(o, img, metal=None):
    """Shade the colour with the occlusion, pack the rest into one image, and dress `o` in the lot."""
    px = lambda im: np.array(im.pixels[:], dtype=np.float32).reshape(-1, 4)
    ao, rough = px(img['ao']), px(img['rough'])
    col = px(img['color'])
    col[:, :3] *= (0.35 + 0.65 * ao[:, :1])
    img['color'].pixels.foreach_set(col.ravel())
    orm = np.ones_like(ao)
    orm[:, 0], orm[:, 1], orm[:, 2] = ao[:, 0], rough[:, 0], px(img['metal'])[:, 0] if metal is None else metal
    im = bpy.data.images.new(f'{o.name}_orm', *img['color'].size, alpha=False)
    im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(orm.ravel())
    img['orm'] = im
    n = Nodes(f'{o.name}_baked')
    def tex(k):
        x = n.add('ShaderNodeTexImage')
        x.image = img[k]
        return x.outputs['Color']
    n.put(n.bsdf.inputs['Base Color'], tex('color'))
    sep = n.add('ShaderNodeSeparateColor')
    n.put(sep.inputs[0], tex('orm'))
    n.put(n.bsdf.inputs['Roughness'], sep.outputs['Green'])
    n.put(n.bsdf.inputs['Metallic'], sep.outputs['Blue'])
    nm = n.add('ShaderNodeNormalMap')
    n.put(nm.inputs['Color'], tex('normal'))
    n.put(n.bsdf.inputs['Normal'], nm.outputs[0])
    n.put(n.bsdf.inputs['Emission Color'], tex('emit'))
    n.put(n.bsdf.inputs['Emission Strength'], 1.0)
    o.data.materials.clear()
    o.data.materials.append(n.mat)
    for p in o.data.polygons:
        p.material_index = 0
    for im in img.values():
        im.pack()


def ship(o, quality=82, fmt='JPEG', size=None, **more):
    """Export one object as GLB, scaled so its longest side (or `size`) is 1 and its nose points to +X."""
    os.makedirs(OUT, exist_ok=True)
    # Blender hands out the old size until it is told that the mesh has changed.
    o.data.update()
    bpy.context.view_layer.update()
    k = 1 / (size or max(o.dimensions))
    o.data.transform(Matrix.Scale(k, 4))
    o.data.update()
    for x in bpy.context.scene.objects:
        x.select_set(x is o)
    f = os.path.join(OUT, f'{o.name}.glb')
    bpy.ops.export_scene.gltf(filepath=f, export_format='GLB', use_selection=True, use_active_scene=True, export_yup=True, export_image_format=fmt, export_image_quality=quality, export_animations=False, export_vertex_color='ACTIVE', **more)
    print('wrote', f, os.path.getsize(f) // 1024, 'KB')


def studio(energy=4.0):
    """One hard sun and a dim cool fill: the light these will be seen in."""
    s = bpy.context.scene
    w = bpy.data.worlds.get('void') or bpy.data.worlds.new('void')
    w.use_nodes = True
    b = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    b.inputs[0].default_value, b.inputs[1].default_value = (0.02, 0.03, 0.05, 1), 1.0
    s.world = w
    l = bpy.data.lights.new('sun', 'SUN')
    l.energy, l.angle = energy, 0.01
    o = bpy.data.objects.new('sun', l)
    o.rotation_euler = (math.radians(48), math.radians(12), math.radians(40))
    s.collection.objects.link(o)
