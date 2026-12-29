"""
Purrgil, the star whale: a rigged model with its own swim loop, from scripts/blender/source/purrgil.blend.

298,000 triangles go down to about 30,000. The folds that costs are baked back in from the full
model, height map included. The skeleton and the loop are kept as they are.
"""
import os, sys
import bpy, math
from mathutils import Matrix, Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit

SIZE, KEEP = 2048, 0.1
bpy.ops.wm.open_mainfile(filepath=os.path.join(kit.ROOT, 'scripts', 'blender', 'source', 'purrgil.blend'), load_ui=False, use_scripts=False)
full, rig, act = bpy.data.objects['Sea creature'], bpy.data.objects['Sea creature rig'], bpy.data.actions['Swim loop']
s = bpy.context.scene
for o in list(s.objects):
    if o not in (full, rig):
        bpy.data.objects.remove(o)
p = bpy.context.preferences.addons['cycles'].preferences
p.compute_device_type = 'OPTIX'
p.refresh_devices()
for d in p.devices:
    d.use = d.type == 'OPTIX'
s.render.engine, s.cycles.device = 'CYCLES', 'GPU'
rig.data.pose_position = 'REST'

# The mesh comes at a hundredth of its scale: put that into the mesh itself.
full.data.transform(full.matrix_local)
full.matrix_local = Matrix()
low = full.copy()
low.data, low.name = full.data.copy(), 'purrgil'
s.collection.objects.link(low)
low.modifiers.clear()
d = low.modifiers.new('thin', 'DECIMATE')
d.ratio = KEEP
bpy.context.view_layer.objects.active = low
for o in s.objects:
    o.select_set(o is low)
bpy.ops.object.modifier_apply(modifier='thin')
low.data.shade_smooth()

# Same layout as the full model, so its pictures fit as they are. Only the folds are baked.
def scaled(name):
    im = bpy.data.images[name].copy()
    im.scale(SIZE, SIZE)
    return im
img = {'color': scaled('sea_creature_color'), 'rough': scaled('sea_creature_roughness')}
for k in ('normal', 'ao'):
    img[k] = bpy.data.images.new(f'purrgil_{k}', SIZE, SIZE, alpha=False)
    img[k].colorspace_settings.name = 'Non-Color'
img['emit'] = bpy.data.images.new('purrgil_emit', 4, 4)
mat = bpy.data.materials.new('bake')
mat.use_nodes = True
low.data.materials.clear()
low.data.materials.append(mat)
n = mat.node_tree.nodes.new('ShaderNodeTexImage')
mat.node_tree.nodes.active = n
long = max(low.dimensions)
s.render.bake.margin = 8
for o in s.objects:
    o.select_set(o in (low, full))
for kind, typ, samples in (('normal', 'NORMAL', 16), ('ao', 'AO', 64)):
    n.image, s.cycles.samples = img[kind], samples
    bpy.ops.object.bake(type=typ, use_selected_to_active=True, cage_extrusion=long * 0.006, max_ray_distance=long * 0.012)
kit.finish(low, img, 0.0)
t = low.data.materials[0].node_tree
b = next(x for x in t.nodes if x.type == 'BSDF_PRINCIPLED')
t.links.remove(b.inputs['Emission Color'].links[0])
b.inputs['Emission Strength'].default_value = 0

low.modifiers.new('Rig', 'ARMATURE').object = rig
bpy.data.objects.remove(full)
# One unit long, centred, nose to +X. On the rig's own node: its keys are in the units it was made in.
box = [low.matrix_world @ Vector(c) for c in low.bound_box]
mid = Vector([(min(c[i] for c in box) + max(c[i] for c in box)) / 2 for i in range(3)])
rig.matrix_world = Matrix.Scale(1 / long, 4) @ Matrix.Rotation(math.pi, 4, 'Z') @ Matrix.Translation(-mid) @ rig.matrix_world
rig.data.pose_position = 'POSE'
# The 121st frame is the first again.
s.frame_start, s.frame_end = 1, 121
for o in s.objects:
    o.select_set(True)
f = os.path.join(kit.OUT, 'purrgil.glb')
bpy.ops.export_scene.gltf(filepath=f, export_format='GLB', use_selection=True, export_yup=True, export_image_format='JPEG', export_image_quality=84,
    export_animations=True, export_animation_mode='ACTIVE_ACTIONS', export_frame_step=2, export_anim_slide_to_zero=True, export_optimize_animation_size=True, export_influence_nb=4,
    export_draco_mesh_compression_enable=True, export_draco_position_quantization=14, export_draco_normal_quantization=10, export_draco_texcoord_quantization=12, export_draco_generic_quantization=12)
low.data.calc_loop_triangles()
print('wrote', f, os.path.getsize(f) // 1024, 'KB', len(low.data.loop_triangles), 'triangles', len(rig.data.bones), 'bones')
