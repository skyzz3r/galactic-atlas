"""
The ships on the trade routes: five models by other people, cut down until a lane of them is cheap.

  cr90        "Star Wars; CR90 Corvette" by Heataker, Sketchfab Free Standard licence
              https://sketchfab.com/3d-models/star-wars-cr90-corvette-6356d19e87494ad8b6f55d0f0e9ec8a7
  hammerhead  "Hammerhead Corvette, Tabletop Scale" by Snickett, CC BY-NC (the file with cargo, .stl)
              https://www.thingiverse.com/thing:2976952
  gr75        "Star Wars: GR-75 Medium Transport" by Daniel (DanielAndersson), CC BY 4.0
              https://sketchfab.com/3d-models/star-wars-gr-75-medium-transport-071b158d02c044ee9b431aeb28b85b6a
  u55         "U-55 Loadlifter TLJ Resistance Transport" by Blue-Six6, CC BY 4.0
              https://sketchfab.com/3d-models/u-55-loadlifter-tlj-resistance-transport-a2ba853ccabc45418a5f213c5b4b6516
  nu          "Nu-Class Shuttle | Starwars CW" by eemil (EmilSc), CC BY-NC 4.0
              https://sketchfab.com/3d-models/nu-class-shuttle-starwars-cw-acef1a618d36439397c9408cf33d7230

Put each download in scripts/blender/source under the name on the left, then npm run models -- cr90 (or any other).
What a ship looks like at full detail is baked onto a much lighter copy of it, on one sheet of images. The
Hammerhead and the U-55 come bare, so they are painted here first, after how they look in Rogue One and The Last Jedi.
"""
import os
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'capital.py')).read())  # for its tools

# name: (turn that brings the nose to +X, triangles to keep, what to leave out: landing gear, cabins nobody sees,
#        size of the cubes for its new skin, whether it has bare sheets that need thickness first)
FLEET = {
    'cr90': (90, 24000, set(), .003, True), 'hammerhead': (180, 12000, set(), .0035, False), 'gr75': (90, 10000, set(), .004, False),
    'u55': (90, 6000, {'Icosphere', 'Object_11', 'Object_15'}, .0035, True), 'nu': (180, 6000, {'Icosphere', 'M_LegF', 'M_LegL', 'M_LegR'}, 0, False)}


# -- paint ----------------------------------------------------------------------------

class Paint(Nodes):
    """Worn paint by position: the ship is one unit long, centred, nose to +X."""
    def __init__(self, name):
        super().__init__(name)
        s = self.add('ShaderNodeSeparateXYZ')
        self.put(s.inputs[0], self.pos)
        self.x, self.y, self.z = s.outputs
        self.ay, self.az = self.math('ABSOLUTE', self.y), self.math('ABSOLUTE', self.z)
        g = self.add('ShaderNodeSeparateXYZ')
        self.geo = self.add('ShaderNodeNewGeometry')
        self.put(g.inputs[0], self.geo.outputs['Normal'])
        self.aft = self.math('LESS_THAN', g.outputs[0], -.9)  # faces that look straight back

    def within(self, v, lo, hi):
        return self.math('MULTIPLY', self.math('GREATER_THAN', v, lo), self.math('LESS_THAN', v, hi))

    def both(self, *m):
        for k in m[1:]:
            m = (self.math('MULTIPLY', m[0], k),)
        return m[0]

    def any(self, *m):
        for k in m[1:]:
            m = (self.math('MAXIMUM', m[0], k),)
        return m[0]

    def near(self, y, z, r):
        d = self.math('ADD', self.math('POWER', self.math('SUBTRACT', self.y, y), 2), self.math('POWER', self.math('SUBTRACT', self.z, z), 2))
        return self.math('LESS_THAN', d, r * r)

    def wear(self, col, bare, scale, dirt=.7):
        """Plates of different age, chipped edges, soot in the corners, streaks run back by years of flight."""
        s1, r1 = self.plates(scale, 'XZ')
        s2, r2 = self.plates(scale * 2.6, 'XY')
        col = self.mix(self.math('MULTIPLY', r1, .5), col, (.62, .62, .64), 'MULTIPLY')
        col = self.mix(self.math('MULTIPLY', r2, .3), col, (.7, .68, .64), 'MULTIPLY')
        m = self.add('ShaderNodeMapping')
        m.inputs['Scale'].default_value = (3, 34, 34)
        self.put(m.inputs[0], self.pos)
        streak = self.add('ShaderNodeTexNoise')
        self.put(streak.inputs['Vector'], m.outputs[0])
        streak.inputs['Scale'].default_value, streak.inputs['Detail'].default_value = 1.6, 6
        col = self.mix(self.ramp(streak.outputs['Fac'], [(.45, (0, 0, 0)), (.72, (dirt, dirt, dirt))]), col, (.055, .048, .04))
        bev, dot = self.add('ShaderNodeBevel', samples=8), self.add('ShaderNodeVectorMath', operation='DOT_PRODUCT')
        bev.inputs['Radius'].default_value = .0035
        self.put(dot.inputs[0], bev.outputs[0])
        self.put(dot.inputs[1], self.geo.outputs['Normal'])
        edge = self.ramp(self.math('SUBTRACT', 1, dot.outputs['Value']), [(.01, (0, 0, 0)), (.10, (1, 1, 1))])
        col = self.mix(self.both(edge, self.math('GREATER_THAN', self.noise(38, 4), .47)), col, bare)
        ao = self.add('ShaderNodeAmbientOcclusion', samples=12)
        ao.inputs['Distance'].default_value = .02
        col = self.mix(self.ramp(ao.outputs['AO'], [(.25, (.85, .85, .85)), (.8, (0, 0, 0))]), col, (.025, .023, .02))
        seams = self.any(s1, self.math('MULTIPLY', s2, .6))
        self.put(self.bsdf.inputs['Base Color'], self.mix(self.math('MULTIPLY', seams, .6), col, (.03, .028, .026)))
        self.put(self.bsdf.inputs['Roughness'], self.math('ADD', .42, self.math('MULTIPLY', self.noise(24, 4), .36)))
        self.put(self.bsdf.inputs['Metallic'], .3)
        bump = self.add('ShaderNodeBump')
        bump.inputs['Strength'].default_value, bump.inputs['Distance'].default_value = .5, .0015
        self.put(bump.inputs['Height'], self.math('SUBTRACT', self.math('MULTIPLY', r1, .4), seams))
        self.put(self.bsdf.inputs['Normal'], bump.outputs[0])

    def light(self, color, mask):
        self.put(self.bsdf.inputs['Emission Color'], (*color, 1))
        self.put(self.bsdf.inputs['Emission Strength'], mask)


def hammerhead(parts):
    """Bone hull, ochre on the head and the back, chipped to primer; dark works between; two crates in the rack."""
    n = Paint('hammerhead_paint')
    col = (.52, .48, .36)
    head, fins = n.math('GREATER_THAN', n.x, .33), n.math('GREATER_THAN', n.az, .07)
    ochre = n.any(
        n.both(head, n.math('LESS_THAN', n.az, .07), n.math('GREATER_THAN', n.x, .36)),          # the block between the fins
        n.both(head, fins, n.within(n.math('SUBTRACT', n.x, n.math('MULTIPLY', n.az, -.34)), .485, .535)),  # down the leading edges
        n.both(n.within(n.x, -.05, .25), n.math('GREATER_THAN', n.z, .052)),                      # the long pod on its back
        n.within(n.x, -.345, -.315), n.both(n.within(n.ay, .145, .165), n.within(n.x, -.27, -.15)))  # rings on the engines and arms
    col = n.mix(n.both(ochre, n.math('GREATER_THAN', n.noise(17, 8, .7), .44)), col, (.50, .235, .03))
    works = n.any(
        n.both(n.within(n.x, .245, .335), n.math('LESS_THAN', n.az, .05)), n.within(n.x, .055, .075),  # neck and waist
        n.both(head, fins, n.math('LESS_THAN', n.ay, .012), n.math('GREATER_THAN', n.x, .39)),    # the groove up the face
        n.math('LESS_THAN', n.x, -.468), n.both(n.within(n.x, .07, .315), n.math('LESS_THAN', n.z, -.052)))  # nozzles, rack
    col = n.mix(works, col, (.075, .074, .075))
    crate = n.both(n.within(n.z, -.143, -.058), n.math('LESS_THAN', n.ay, .040))
    col = n.mix(n.both(crate, n.within(n.x, .083, .191)), col, (.26, .085, .035))
    col = n.mix(n.both(crate, n.within(n.x, .192, .298)), col, (.075, .13, .145))
    n.wear(col, (.30, .29, .27), 16)
    n.light((1, .52, .20), n.both(n.aft, n.math('LESS_THAN', n.x, -.3), n.any(n.near(.118, .01, .036), n.near(-.118, .01, .036), n.near(0, -.163, .036))))
    for o in parts:
        o.data.materials.append(n.mat)


def u55(parts):
    """Bare grey plate, one faded ochre line along each shoulder, a soot-dark belly, dim windows."""
    n = Paint('u55_paint')
    ahead = n.math('MAXIMUM', n.math('SUBTRACT', n.x, .15), 0)
    line = n.math('SUBTRACT', n.z, n.math('SUBTRACT', .050, n.math('MULTIPLY', n.math('MULTIPLY', ahead, ahead), .29)))
    stripe = n.both(n.within(line, -.006, .006), n.within(n.x, -.29, .42), n.math('GREATER_THAN', n.noise(13, 7, .7), .40))
    col = n.mix(stripe, (.235, .235, .23), (.44, .22, .045))
    col = n.mix(n.math('LESS_THAN', n.z, -.055), col, (.10, .10, .102))
    col = n.mix(n.both(n.within(n.z, -.055, .013), n.math('GREATER_THAN', n.x, -.07)), col, (.12, .115, .10))  # the window band
    n.wear(col, (.46, .45, .42), 13, .6)
    n.light((.62, .82, 1), n.both(n.aft, n.any(n.both(n.math('LESS_THAN', n.x, -.49), n.math('LESS_THAN', n.ay, .10)), n.both(n.within(n.x, -.40, -.37), n.math('GREATER_THAN', n.z, .05)))))
    g = Paint('u55_glass')
    g.put(g.bsdf.inputs['Base Color'], (.012, .014, .018, 1))
    g.put(g.bsdf.inputs['Roughness'], .15)
    g.light((1, .74, .42), g.math('MULTIPLY', g.noise(9, 2), .42))
    for o in parts:
        o.data.materials.clear()
        o.data.materials.append((g if o.name.startswith('Object_17') else n).mat)


# -- from the full ship to the light one ------------------------------------------------------

def carry(src, o, size, reach=.005):
    """Bake what `src` looks like onto `o`. Every channel but two goes through as plain light, so any shader will do."""
    s, img, wires = bpy.context.scene, {}, []
    b = s.render.bake
    b.use_selected_to_active, b.cage_extrusion, b.max_ray_distance, b.margin = True, reach, reach * 3, 8
    low = Nodes(f'{o.name}_low')
    o.data.materials.clear()
    o.data.materials.append(low.mat)
    at = low.add('ShaderNodeTexImage')
    low.t.nodes.active = at
    for m in src.data.materials:
        t = m.node_tree
        out = next(x for x in t.nodes if x.type == 'OUTPUT_MATERIAL' and x.is_active_output).inputs[0]
        wires.append((t, next(x for x in t.nodes if x.type == 'BSDF_PRINCIPLED').inputs, out, out.links[0].from_socket, t.nodes.new('ShaderNodeEmission')))

    def feed(t, a, z):
        """Give input `a` whatever input `z` gets."""
        for l in list(a.links):
            t.links.remove(l)
        if z.links:
            t.links.new(z.links[0].from_socket, a)
        else:
            v = z.default_value
            a.default_value = v if type(v) is not float or a.type == 'VALUE' else (v, v, v, 1)

    for x in s.objects:
        x.select_set(x in (src, o))
    bpy.context.view_layer.objects.active = o
    for kind, socket in (('color', 'Base Color'), ('rough', 'Roughness'), ('metal', 'Metallic'), ('emit', 'Emission Color'), ('ao', None), ('normal', None)):
        im = img[kind] = bpy.data.images.new(f'{o.name}_{kind}', size, size, alpha=False)
        im.colorspace_settings.name = 'sRGB' if kind in ('color', 'emit') else 'Non-Color'
        at.image = im
        for t, i, out, was, lamp in wires:
            if socket:
                feed(t, lamp.inputs['Color'], i[socket])
                lamp.inputs['Strength'].default_value = 1
                if kind == 'emit':
                    feed(t, lamp.inputs['Strength'], i['Emission Strength'])
                    if not lamp.inputs['Strength'].links:
                        lamp.inputs['Strength'].default_value = min(1, lamp.inputs['Strength'].default_value)
            t.links.new(lamp.outputs[0] if socket else was, out)
        s.cycles.samples = {'ao': 48, 'color': 16, 'normal': 16}.get(kind, 4)
        bpy.ops.object.bake(type='EMIT' if socket else kind.upper())
        if kind == 'rough':  # some of these come polished like mirrors, and flare white in the sun
            im.pixels = [max(v, .42) for v in im.pixels]
    b.use_selected_to_active = False
    return img


def skin(o, cube, thicken):
    """These ships are thousands of loose plates, which tear when thinned. Wrap them in one closed skin first."""
    bpy.context.view_layer.objects.active = o
    if thicken:
        m = o.modifiers.new('thick', 'SOLIDIFY')
        m.thickness, m.offset = cube * 1.6, -1
        bpy.ops.object.modifier_apply(modifier=m.name)
    m = o.modifiers.new('skin', 'REMESH')
    m.mode, m.voxel_size = 'VOXEL', cube
    bpy.ops.object.modifier_apply(modifier=m.name)


def build(name, size=1024):
    turn, tris, drop, cube, thicken = FLEET[name]
    parts = bring(name, turn, drop)
    if name in PAINTED:
        PAINTED[name](parts)
        # Its worn edges and sooty corners are traced; a graphics card spends minutes compiling for that, the processor none.
        bpy.context.scene.cycles.device = 'CPU'
    src = close(f'{name}_full', parts)
    o = src.copy()
    o.data = src.data.copy()
    bpy.context.scene.collection.objects.link(o)
    o.name = o.data.name = name
    if cube:
        skin(o, cube, thicken)
    thin(o, tris / sum(len(p.vertices) - 2 for p in o.data.polygons))
    while o.data.uv_layers:
        o.data.uv_layers.remove(o.data.uv_layers[0])
    o.data.uv_layers.new(name='sheet')
    unwrap(o, .004)
    img = carry(src, o, size)
    finish(o, img)
    for k in ('orm', 'emit'):
        img[k].scale(size // 2, size // 2)
        img[k].pack()
    ship(o, size=1, **PACKED)  # by its length, though the shuttle is wider than it is long


PAINTED = {'hammerhead': hammerhead, 'u55': u55}
for name in [a for a in sys.argv[sys.argv.index('--') + 1:] if a in FLEET] if '--' in sys.argv else FLEET:
    build(name)
