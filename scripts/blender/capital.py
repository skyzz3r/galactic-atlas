"""
The two warships made by other people, cut down to what the map can carry.

  venator     "Venator Class Star Destroyer" by ForkyForklift, CC BY 4.0
              https://sketchfab.com/3d-models/venator-class-star-destroyer-ff65cd3c27234615a3b68088f67e99e4
  munificent  "General Grievous Munificent Ship" by Cpt.Kirk, CC BY 4.0
              https://sketchfab.com/3d-models/general-grievous-munificent-ship-7348997beef0429dbd87038ef2d46622

Download each as .glb (needs a free Sketchfab account) to scripts/blender/source/<name>.glb, then
npm run models -- venator munificent. Each comes out as one mesh with one sheet of images, so a ship
is one draw. The Venator is thinned where it does not show and keeps its maker's textures as they are.
The Munificent has few faces but only flat paint, so it gains relief, wear and lights before it is baked.
"""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE, 'kit.py')).read())

CELL = 512
# These two carry the most points by far, so theirs are packed; the app unpacks them off the main thread.
PACKED = dict(fmt='WEBP', export_draco_mesh_compression_enable=True, export_draco_position_quantization=15, export_draco_texcoord_quantization=14, export_draco_normal_quantization=10)
# sheet: size in cells. parts: material -> (cell x, cell y, cells wide, share of the triangles to keep).
# Hulls stay whole: their triangles are few and their shading is part of the relief.
SHEET, PARTS = (8, 4), {
    'Venator_Body_Top': (0, 0, 2, 1), 'venator_body_middle': (2, 0, 2, 1), 'venator_body_bottom': (4, 0, 2, 1), 'Venator_Bridge': (6, 0, 2, 1),
    'engines': (0, 2, 2, .2), 'greebles1': (2, 2, 1, .12), 'greebles2': (3, 2, 1, .12), 'bottom_greebles': (2, 3, 1, .08),
    'doors': (3, 3, 1, .3), 'turbolaser_1': (4, 2, 1, .08), 'Turbo2': (4, 3, 1, .25), 'emission': (7, 3, 1, 1)}


def bring(name, turn=0, drop=set()):
    """Import, and keep only the surfaces, each where it stands with its nose (after `turn` degrees) to +X. `drop` names objects or materials."""
    stage(name)
    f = os.path.join(HERE, 'source', name)
    if os.path.exists(f + '.stl'):
        bpy.ops.wm.stl_import(filepath=f + '.stl')
    else:
        bpy.ops.import_scene.gltf(filepath=f + '.glb')
    scene, spin = bpy.context.scene, Matrix.Rotation(math.radians(turn), 4, 'Z')
    parts = [o for o in scene.objects if o.type == 'MESH' and len(o.data.polygons) and not drop & {o.name, *(m.name for m in o.data.materials)}]
    for o in parts:
        o.data = o.data.copy()
        o.data.transform(spin @ o.matrix_world)
        o.parent, o.matrix_world = None, Matrix()
    for o in list(scene.objects):
        if o not in parts:
            bpy.data.objects.remove(o, do_unlink=True)
    return parts


def close(name, parts):
    """One mesh, one unit long, centred."""
    for o in bpy.context.scene.objects:
        o.select_set(o in parts)
    o = bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    o.name = o.data.name = name
    lo, hi = [Vector(f(v.co[i] for v in o.data.vertices) for i in range(3)) for f in (min, max)]
    o.data.transform(Matrix.Scale(1 / (hi.x - lo.x), 4) @ Matrix.Translation(-(lo + hi) / 2))
    print(name, len(o.data.polygons), 'triangles')
    return o


def image(socket):
    """The picture that feeds a socket, however many nodes lie between."""
    for l in socket.links:
        n = l.from_node
        if n.type == 'TEX_IMAGE':
            return n.image
        for s in n.inputs:
            i = image(s)
            if i:
                return i


def tile(socket, size, flat):
    """That picture at the size of its place on the sheet, or one flat colour."""
    i = image(socket)
    if not i:
        return np.full((size, size, 4), (*flat, 1), np.float32)
    c = i.copy()
    c.scale(size, size)
    a = np.array(c.pixels[:], np.float32).reshape(size, size, 4)
    bpy.data.images.remove(c)
    return a


srgb = lambda v: [12.92 * x if x <= .0031308 else 1.055 * x ** (1 / 2.4) - .055 for x in v]


def venator():
    W, H = SHEET[0] * CELL, SHEET[1] * CELL
    put = {k: np.zeros((H, W, 4), np.float32) for k in ('color', 'ao', 'rough', 'metal', 'normal', 'emit')}
    for a in put.values():
        a[..., 3] = 1
    put['normal'][..., :3] = (.5, .5, 1)
    done, out = set(), []
    for o in bring('venator', 90):
        me, m = o.data, o.data.materials[0]
        x, y, n, keep = PARTS[m.name]
        if m.name not in done:
            done.add(m.name)
            b = next(q for q in m.node_tree.nodes if q.type == 'BSDF_PRINCIPLED').inputs
            size, at = n * CELL, np.s_[y * CELL:(y + n) * CELL, x * CELL:(x + n) * CELL]
            put['color'][at] = tile(b['Base Color'], size, srgb(b['Base Color'].default_value[:3]))
            orm = tile(b['Roughness'], size, (1, b['Roughness'].default_value, b['Metallic'].default_value))
            for k, c in (('ao', 0), ('rough', 1), ('metal', 2)):
                put[k][at] = orm[..., c:c + 1]
            put['normal'][at] = tile(b['Normal'], size, (.5, .5, 1))
            if b['Emission Strength'].default_value > 0:
                put['emit'][at] = tile(b['Emission Color'], size, srgb(b['Emission Color'].default_value[:3]))
        uv = np.empty(len(me.loops) * 2, np.float32)
        me.uv_layers[0].uv.foreach_get('vector', uv)
        # Whole faces sit a square or more away from the first one in places; the picture repeats, a sheet does not.
        uv = uv.reshape(-1, 3, 2)
        uv = (uv - np.floor(uv.mean(1, keepdims=True))).clip(0, 1)
        me.uv_layers[0].uv.foreach_set('vector', ((uv * n + (x, y)) / SHEET).astype(np.float32).ravel())
        me.uv_layers[0].name = 'sheet'
        out.append(thin(o, keep))
    o, img = close('venator', out), {}
    for k, a in put.items():
        img[k] = bpy.data.images.new(f'venator_{k}', W, H, alpha=False)
        img[k].colorspace_settings.name = 'sRGB' if k in ('color', 'emit') else 'Non-Color'
        img[k].pixels.foreach_set(a.ravel())
    finish(o, img)
    # Shine and glow are soft or flat, so they need less of the graphics memory than paint and relief.
    for k, d in (('orm', 2), ('emit', 8)):
        img[k].scale(W // d, H // d)
        img[k].pack()
    ship(o, **PACKED)


def thin(o, keep):
    """Drop triangles where nobody will count them."""
    if keep == 1:
        return o
    for x in bpy.context.scene.objects:
        x.select_set(x is o)
    bpy.context.view_layer.objects.active = o
    was = len(o.data.polygons)
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=max(o.dimensions) * 1e-5)
    bpy.ops.object.mode_set(mode='OBJECT')
    d = o.modifiers.new('thin', 'DECIMATE')
    d.ratio, d.use_collapse_triangulate = keep, True
    bpy.ops.object.modifier_apply(modifier=d.name)
    o.data.validate()
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))
    print('  ', o.name, was, '->', len(o.data.polygons))
    return o


def dress(m):
    """The maker's paint, with what it lacks: relief from its own dark lines, wear, dull metal and lit ports."""
    if m.name in ('Color_D04', 'Color_H04'):  # the engine mouths, the bridge windows
        return glow(m.name + '_lit', (1.0, .50, .20) if m.name == 'Color_D04' else (.20, .62, .80))
    n = Nodes(m.name + '_worn')
    base = next(q for q in m.node_tree.nodes if q.type == 'BSDF_PRINCIPLED').inputs['Base Color']
    i = image(base)
    if i:
        uv, x = n.add('ShaderNodeUVMap', uv_map='UVMap'), n.add('ShaderNodeTexImage', image=i)
        n.put(x.inputs[0], uv.outputs[0])
        paint = x.outputs['Color']
        # Read again, smoothly: relief drawn from square pixels comes out as rows of dashes.
        h = n.add('ShaderNodeTexImage', image=i, interpolation='Cubic')
        n.put(h.inputs[0], uv.outputs[0])
    else:
        paint = tuple(base.default_value)
    bw = n.add('ShaderNodeRGBToBW')
    n.put(bw.inputs[0], h.outputs['Color'] if i else paint)
    lum = bw.outputs[0]
    # Big plates of slightly different age, then soot that gathers in patches.
    _, r = n.plates(9)
    col = n.mix(1.0, paint, n.ramp(r, [(0, (.70, .72, .76)), (1, (.92, .92, .92))]), 'MULTIPLY')
    col = n.mix(n.ramp(n.noise(5, 8, .62), [(.46, (0, 0, 0)), (.78, (.6, .6, .6))]), col, (.09, .085, .08))
    n.put(n.bsdf.inputs['Base Color'], col)
    n.put(n.bsdf.inputs['Metallic'], .35)
    n.put(n.bsdf.inputs['Roughness'], n.math('ADD', .46, n.math('MULTIPLY', n.noise(7, 4), .26)))
    bump = n.add('ShaderNodeBump')
    bump.inputs['Strength'].default_value, bump.inputs['Distance'].default_value = .6, .0012
    n.put(bump.inputs['Height'], n.math('ADD', lum, n.math('MULTIPLY', r, .25)))
    n.put(n.bsdf.inputs['Normal'], bump.outputs[0])
    if m.name == 'cis_cap_fedcoreship_03':
        n.put(n.bsdf.inputs['Emission Color'], (1, .80, .52, 1))
        n.put(n.bsdf.inputs['Emission Strength'], n.math('GREATER_THAN', lum, .42))
    return n.mat


def munificent():
    # Its modeller's program gave every face a plain twin that looks the other way; those only fight with the real ones.
    parts = bring('munificent', drop={'material'})
    for o in parts:
        o.data.materials[0] = dress(o.data.materials[0])
    o = close('munificent', parts)
    uv = o.data.uv_layers
    uv.active = uv.new(name='sheet')
    unwrap(o, 0.0015)
    bake(o, 3072)
    uv.remove(uv['UVMap'])
    ship(o, **PACKED)


SHIPS = {'venator': venator, 'munificent': munificent}
for name in [a for a in sys.argv[sys.argv.index('--') + 1:] if a in SHIPS] if '--' in sys.argv else SHIPS:
    SHIPS[name]()
