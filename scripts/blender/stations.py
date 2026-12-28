"""
Model the map's space stations and bake their ambient occlusion into vertex colour.

Run: blender -b -P scripts/blender/stations.py -- public/models/stations.glb

Four hulls, one per kind of station the plate marks with a diamond, plus the ring
the plate calls Glavis Ringworld. Vertex colour carries: R = baked occlusion,
G = lit windows, B = accent paint. The app's shader reads those, so no textures ship.
"""
import bpy, bmesh, math, random, sys
from mathutils import Vector, Matrix, noise

out = sys.argv[sys.argv.index('--') + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
rnd = random.Random(77)


def ring(bm, R, r_in, h, seg=96, y=0.0):
    """A flat-sided torus: the wheel shape most stations are built around."""
    prof = [(R - r_in, -h * 0.6), (R + r_in * 0.6, -h), (R + r_in, -h * 0.35), (R + r_in, h * 0.35), (R + r_in * 0.6, h), (R - r_in, h * 0.6)]
    rows = []
    for i in range(seg):
        a = i / seg * math.tau
        rows.append([bm.verts.new((math.cos(a) * p, math.sin(a) * p, z + y)) for p, z in prof])
    for i in range(seg):
        A, B = rows[i], rows[(i + 1) % seg]
        for j in range(len(prof)):
            k = (j + 1) % len(prof)
            bm.faces.new((A[j], B[j], B[k], A[k]))


def lathe(bm, prof, seg=48):
    rows = []
    for i in range(seg):
        a = i / seg * math.tau
        rows.append([bm.verts.new((math.cos(a) * r, math.sin(a) * r, z)) for r, z in prof])
    for i in range(seg):
        A, B = rows[i], rows[(i + 1) % seg]
        for j in range(len(prof) - 1):
            bm.faces.new((A[j], B[j], B[j + 1], A[j + 1]))
    for j, flip in ((0, True), (-1, False)):
        loop = [r[j] for r in rows]
        bm.faces.new(loop[::-1] if flip else loop)


def box(bm, c, s, rot=0.0):
    m = Matrix.Translation(c) @ Matrix.Rotation(rot, 4, 'Z') @ Matrix.Diagonal((*s, 1))
    bmesh.ops.create_cube(bm, size=1, matrix=m)


def greeble(bm, amount, depth, scale=1.0):
    """Panel the hull, then push random panels in and out: the kit-bashed look of the films."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    faces = [f for f in bm.faces if f.calc_area() > 0.0006 * scale]
    for f in rnd.sample(faces, int(len(faces) * amount)):
        if not f.is_valid:
            continue
        res = bmesh.ops.inset_individual(bm, faces=[f], thickness=math.sqrt(f.calc_area()) * rnd.uniform(0.08, 0.22), depth=0)
        d = depth * rnd.choice((-0.7, 0.5, 0.8, 1.3)) * rnd.uniform(0.5, 1)
        n = f.normal.copy()
        for v in f.verts:
            v.co += n * d


def wheel():
    bm = bmesh.new()
    ring(bm, 0.86, 0.11, 0.10, 120)
    lathe(bm, [(0.02, -0.42), (0.07, -0.40), (0.10, -0.22), (0.24, -0.14), (0.27, 0.0), (0.24, 0.13), (0.13, 0.20), (0.11, 0.34), (0.05, 0.44), (0.015, 0.62)], 48)
    for i in range(6):
        a = i / 6 * math.tau
        box(bm, (math.cos(a) * 0.52, math.sin(a) * 0.52, 0), (0.56, 0.07, 0.06), a)
    for i in range(14):
        a = rnd.random() * math.tau
        box(bm, (math.cos(a) * 0.99, math.sin(a) * 0.99, 0), (0.09, 0.03, 0.05), a)
    return bm


def spire():
    bm = bmesh.new()
    lathe(bm, [(0.01, -1.0), (0.03, -0.92), (0.05, -0.60), (0.12, -0.42), (0.34, -0.20), (0.42, -0.08), (0.42, 0.02), (0.30, 0.12), (0.17, 0.20), (0.15, 0.42), (0.09, 0.50), (0.07, 0.78), (0.02, 0.86), (0.008, 1.05)], 64)
    ring(bm, 0.56, 0.05, 0.035, 96, -0.05)
    for i in range(8):
        a = i / 8 * math.tau
        box(bm, (math.cos(a) * 0.47, math.sin(a) * 0.47, -0.05), (0.16, 0.025, 0.03), a)
    for i in range(18):
        a, z = rnd.random() * math.tau, rnd.uniform(0.22, 0.45)
        box(bm, (math.cos(a) * 0.17, math.sin(a) * 0.17, z), (0.06, 0.04, rnd.uniform(0.03, 0.10)), a)
    return bm


def saucer():
    bm = bmesh.new()
    lathe(bm, [(0.05, -0.50), (0.10, -0.46), (0.12, -0.26), (0.40, -0.16), (0.78, -0.07), (0.92, -0.02), (0.92, 0.03), (0.74, 0.09), (0.44, 0.15), (0.40, 0.22), (0.22, 0.27), (0.18, 0.40), (0.05, 0.43), (0.02, 0.60)], 96)
    for i in range(5):
        a = i / 5 * math.tau + 0.3
        box(bm, (math.cos(a) * 1.0, math.sin(a) * 1.0, 0.0), (0.26, 0.10, 0.05), a)
        box(bm, (math.cos(a) * 1.13, math.sin(a) * 1.13, 0.0), (0.04, 0.20, 0.09), a)
    return bm


def platform():
    """A drifting industrial yard: modules bolted along a keel."""
    bm = bmesh.new()
    box(bm, (0, 0, 0), (1.9, 0.12, 0.10))
    box(bm, (0, 0, 0), (0.12, 1.1, 0.08))
    for i in range(26):
        x = rnd.uniform(-0.9, 0.9)
        box(bm, (x, rnd.choice((-1, 1)) * rnd.uniform(0.07, 0.20), rnd.uniform(-0.12, 0.14)), (rnd.uniform(0.08, 0.24), rnd.uniform(0.06, 0.18), rnd.uniform(0.05, 0.18)))
    for s in (-1, 1):
        lathe_at = Matrix.Translation((s * 0.62, 0, 0))
        n = len(bm.verts)
        lathe(bm, [(0.02, -0.34), (0.16, -0.26), (0.20, 0.0), (0.16, 0.26), (0.02, 0.36)], 24)
        bm.verts.ensure_lookup_table()
        for v in list(bm.verts)[n:]:
            v.co = lathe_at @ v.co
    return bm


def ringworld():
    """Glavis: a thin habitat band, city on the inside face, open to space at the centre."""
    bm = bmesh.new()
    ring(bm, 1.0, 0.035, 0.13, 220)
    for i in range(90):
        a = rnd.random() * math.tau
        h = rnd.uniform(0.01, 0.05)
        box(bm, (math.cos(a) * (0.965 - h / 2), math.sin(a) * (0.965 - h / 2), rnd.uniform(-0.07, 0.07)), (h, rnd.uniform(0.01, 0.05), rnd.uniform(0.01, 0.04)), a)
    return bm


def finish(name, bm, amount, depth):
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if e.calc_length() > 0.16], cuts=2, use_grid_fill=True)
    greeble(bm, amount, depth)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    # Hard panel edges: every corner owns its normal, as on a machined hull.
    for p in me.polygons:
        p.use_smooth = False
    # Occlusion by casting rays from each face, so crevices go dark without a texture.
    dg = bpy.context.evaluated_depsgraph_get()
    from mathutils.bvhtree import BVHTree
    bvh = BVHTree.FromObject(ob, dg)
    dirs = []
    for i in range(40):
        z = 1 - 2 * (i + 0.5) / 40
        t = i * 2.39996
        s = math.sqrt(1 - z * z)
        dirs.append(Vector((math.cos(t) * s, math.sin(t) * s, z)))
    col = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
    for p in me.polygons:
        o, hit, tot = p.center + p.normal * 0.002, 0, 0
        for d in dirs:
            c = d.dot(p.normal)
            if c > 0.05:
                tot += c
                if bvh.ray_cast(o, d, 0.45)[0] is not None:
                    hit += c
        ao = 1 - 0.85 * hit / max(tot, 1e-6)
        lit = 1.0 if rnd.random() < 0.14 and p.area < 0.004 else 0.0
        paint = 1.0 if noise.noise(p.center * 2.3) > 0.22 else 0.0
        for li in p.loop_indices:
            col.data[li].color = (ao, lit, paint, 1)
    print(name, len(me.polygons), 'triangles')


finish('wheel', wheel(), 0.55, 0.012)
finish('spire', spire(), 0.55, 0.012)
finish('saucer', saucer(), 0.55, 0.012)
finish('platform', platform(), 0.6, 0.014)
finish('ringworld', ringworld(), 0.5, 0.006)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_normals=True, export_texcoords=False, export_materials='NONE', export_vertex_color='ACTIVE', export_all_vertex_colors=False)
