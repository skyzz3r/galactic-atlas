"""
Set the logotype in Star Jedi and write its outlines to src/ui/logo.json.

Run: blender -b -P scripts/logo/logo.py

Star Jedi is freeware by Davide Canavero (Boba Fonts), who asks that it only be passed
on as the complete zip, which is why that sits here untouched and no font file ships.
"""
import bpy, json, os, tempfile, zipfile

here = os.path.dirname(os.path.abspath(__file__))
with tempfile.TemporaryDirectory() as tmp:
    ttf = zipfile.ZipFile(os.path.join(here, 'star_jedi.zip')).extract('starjedi/Starjedi.ttf', tmp)
    font = bpy.data.fonts.load(ttf)

    def line(text):
        cu = bpy.data.curves.new('t', 'FONT')
        cu.body, cu.font, cu.size = text, font, 100
        ob = bpy.data.objects.new('t', cu)
        bpy.context.collection.objects.link(ob)
        bpy.context.view_layer.objects.active = ob
        ob.select_set(True)
        bpy.ops.object.convert(target='CURVE')
        d, xs, ys = '', [], []
        for s in bpy.context.object.data.splines:
            p = s.bezier_points
            f = lambda v: f'{v[0]:.1f} {-v[1]:.1f}'
            d += 'M' + f(p[0].co)
            for i in range(len(p)):
                a, b = p[i], p[(i + 1) % len(p)]
                d += f'C{f(a.handle_right)} {f(b.handle_left)} {f(b.co)}'
            d += 'Z'
            xs += [q.co[0] for q in p]
            ys += [-q.co[1] for q in p]
        bpy.ops.object.delete()
        return {'d': d, 'box': [round(v, 1) for v in (min(xs), min(ys), max(xs), max(ys))]}

    out = {'top': line('galacTic'), 'low': line('=aTlaS+')}
json.dump(out, open(os.path.join(here, '..', '..', 'src', 'ui', 'logo.json'), 'w'))
print('LOGO', out['top']['box'], out['low']['box'], len(json.dumps(out)))
