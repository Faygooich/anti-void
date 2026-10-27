"""
The default back of a badge (src/ui/badges/pin-back.webp): a pinback button seen from behind, after
the author's sketch (D:/desektop/badge_задник.png) - the light rolled edge of the front shell, a
dark collar ring, the light back plate, and the steel pin across it with its coil and point.

Semi-stylized on purpose (the author: "not too real, not a cartoon either"): the metal is lit for
real, then its light is laid onto a few soft bands of the sketch's greys (Shader to RGB, EEVEE);
a few big scratches and some grime for wear; thin ink lines along the edges (Freestyle), as the
rest of the interface is drawn.

  blender -b -P tools/badges/pin-back.py -- out.png
  ffmpeg -i out.png -c:v libwebp -quality 88 src/ui/badges/pin-back.webp
"""
import math
import sys

import bmesh
import bpy

out = sys.argv[sys.argv.index('--') + 1]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'BLENDER_EEVEE_NEXT'
scene.eevee.taa_render_samples = 32
scene.render.resolution_x = scene.render.resolution_y = 512
scene.render.film_transparent = True
scene.view_settings.view_transform = 'Standard'
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'


def hex_rgb(h):
    h = h.lstrip('#')
    srgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    return (*lin, 1.0)


def link(nt, a, b):
    nt.links.new(a, b)


def semi(name, bands, highlight, metallic=0.75, rough=0.32, wear=1.0, seed=0.0):
    """
    Metal lit for real, its light mapped onto `bands` [(position, '#hex')] with soft (eased) steps;
    scratches show `highlight`, grime darkens a little.
    """
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    n = nt.nodes
    bsdf = n['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (0.8, 0.8, 0.8, 1)
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = rough
    coord = n.new('ShaderNodeTexCoord')

    # A few long scratches, only in some places.
    scratches = None
    for i, (rot, stretch) in enumerate([(0.4, 60), (1.7, 80), (2.6, 50)]):
        mp = n.new('ShaderNodeMapping')
        mp.inputs['Rotation'].default_value = (0, 0, rot + seed)
        mp.inputs['Scale'].default_value = (1.0, stretch, 1)
        mp.inputs['Location'].default_value = (seed * 3 + i, i * 1.7, 0)
        link(nt, coord.outputs['Object'], mp.inputs['Vector'])
        nz = n.new('ShaderNodeTexNoise')
        nz.inputs['Scale'].default_value = 2.0 + i
        nz.inputs['Detail'].default_value = 0.5
        link(nt, mp.outputs['Vector'], nz.inputs['Vector'])
        ramp = n.new('ShaderNodeValToRGB')
        ramp.color_ramp.elements[0].position = 0.69
        ramp.color_ramp.elements[1].position = 0.705
        link(nt, nz.outputs['Fac'], ramp.inputs['Fac'])
        patch = n.new('ShaderNodeTexNoise')
        patch.noise_dimensions = '4D'
        patch.inputs['Scale'].default_value = 1.3
        patch.inputs['W'].default_value = i + seed
        link(nt, coord.outputs['Object'], patch.inputs['Vector'])
        pr = n.new('ShaderNodeMapRange')
        pr.inputs['From Min'].default_value = 0.5
        pr.inputs['From Max'].default_value = 0.6
        link(nt, patch.outputs['Fac'], pr.inputs['Value'])
        mul = n.new('ShaderNodeMath')
        mul.operation = 'MULTIPLY'
        link(nt, ramp.outputs['Color'], mul.inputs[0])
        link(nt, pr.outputs['Result'], mul.inputs[1])
        if scratches is None:
            scratches = mul
        else:
            mx = n.new('ShaderNodeMath')
            mx.operation = 'MAXIMUM'
            link(nt, scratches.outputs[0], mx.inputs[0])
            link(nt, mul.outputs[0], mx.inputs[1])
            scratches = mx
    sc = n.new('ShaderNodeMath')
    sc.operation = 'MULTIPLY'
    sc.inputs[1].default_value = wear
    link(nt, scratches.outputs[0], sc.inputs[0])

    # Soft dents bend the light a little (so the bands wobble, as on pressed tin).
    vor = n.new('ShaderNodeTexVoronoi')
    vor.feature = 'SMOOTH_F1'
    vor.inputs['Scale'].default_value = 6
    link(nt, coord.outputs['Object'], vor.inputs['Vector'])
    bump = n.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.12
    bump.inputs['Distance'].default_value = 0.01
    link(nt, vor.outputs['Distance'], bump.inputs['Height'])
    link(nt, bump.outputs['Normal'], bsdf.inputs['Normal'])

    # The light, as a grey level, onto the bands.
    s2r = n.new('ShaderNodeShaderToRGB')
    link(nt, bsdf.outputs['BSDF'], s2r.inputs['Shader'])
    bw = n.new('ShaderNodeRGBToBW')
    link(nt, s2r.outputs['Color'], bw.inputs['Color'])
    cr = n.new('ShaderNodeValToRGB')
    cr.color_ramp.interpolation = 'EASE'
    els = cr.color_ramp.elements
    els[0].position, els[0].color = bands[0][0], hex_rgb(bands[0][1])
    els[1].position, els[1].color = bands[-1][0], hex_rgb(bands[-1][1])
    for pos, col in bands[1:-1]:
        e = els.new(pos)
        e.color = hex_rgb(col)
    link(nt, bw.outputs['Val'], cr.inputs['Fac'])

    # Grime: a little darker in patches.
    grime = n.new('ShaderNodeTexNoise')
    grime.noise_dimensions = '4D'
    grime.inputs['Scale'].default_value = 3
    grime.inputs['Detail'].default_value = 3
    grime.inputs['W'].default_value = seed + 7
    link(nt, coord.outputs['Object'], grime.inputs['Vector'])
    gr = n.new('ShaderNodeMapRange')
    gr.inputs['From Min'].default_value = 0.55
    gr.inputs['From Max'].default_value = 0.75
    gr.inputs['To Max'].default_value = 0.2
    link(nt, grime.outputs['Fac'], gr.inputs['Value'])
    dark = n.new('ShaderNodeMix')
    dark.data_type = 'RGBA'
    dark.blend_type = 'MULTIPLY'
    link(nt, gr.outputs['Result'], dark.inputs['Factor'])
    link(nt, cr.outputs['Color'], dark.inputs['A'])
    dark.inputs['B'].default_value = hex_rgb('#6b6358')

    lit = n.new('ShaderNodeMix')
    lit.data_type = 'RGBA'
    link(nt, sc.outputs[0], lit.inputs['Factor'])
    link(nt, dark.outputs['Result'], lit.inputs['A'])
    lit.inputs['B'].default_value = hex_rgb(highlight)

    em = n.new('ShaderNodeEmission')
    link(nt, lit.outputs['Result'], em.inputs['Color'])
    link(nt, em.outputs['Emission'], n['Material Output'].inputs['Surface'])
    return m


# The sketch's greys: the light rim and plate, the dark collar; the steel pin lighter and cooler.
tin = semi('tin', [(0.0, '#5f5f5f'), (0.18, '#858585'), (0.45, '#9b9b9b'), (0.75, '#b9b9b9'), (0.95, '#e6e6e6')], '#d7d7d7', seed=0.0)
collar = semi('collar', [(0.0, '#2b2b2c'), (0.3, '#4a4a4b'), (0.6, '#585859'), (0.92, '#8a8a8b')], '#7a7a7b', metallic=0.4, rough=0.45, wear=0.6, seed=2.0)
steel = semi('steel', [(0.0, '#46484c'), (0.3, '#7e8187'), (0.65, '#b7bbc1'), (0.92, '#f1f3f6')], '#ffffff', rough=0.22, wear=0.3, seed=5.0)


def lathe(name, profile, mat, steps=128):
    """Turns a profile of (radius, height) points round the Z axis."""
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    bm = bmesh.new()
    verts = [bm.verts.new((r, 0, z)) for r, z in profile]
    edges = [bm.edges.new((verts[i], verts[i + 1])) for i in range(len(verts) - 1)]
    bmesh.ops.spin(bm, geom=verts + edges, cent=(0, 0, 0), axis=(0, 0, 1), angle=2 * math.pi, steps=steps, use_merge=True)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    mesh.materials.append(mat)
    return obj


# The back plate, flat with a soft lip; the collar ring, raised and bevelled; the shell's rolled edge.
lathe('plate', [(0, 0), (0.6, 0), (0.70, 0.002), (0.725, 0.01)], tin)
lathe('collar', [(0.725, 0.01), (0.74, 0.034), (0.76, 0.042), (0.84, 0.042), (0.865, 0.034), (0.88, 0.012), (0.9, 0.004)], collar)
edge = [(0.9, 0.004)]
for i in range(1, 25):
    a = math.pi - math.pi * i / 24
    edge.append((0.95 + 0.05 * math.cos(a), 0.012 + 0.03 * math.sin(a)))
edge.append((1.0, -0.02))
lathe('rim', edge, tin)


def wire(name, points, bevel=0.017):
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = bevel
    cu.bevel_resolution = 4
    sp = cu.splines.new('POLY')
    sp.points.add(len(points) - 1)
    for p, (x, y, z) in zip(sp.points, points):
        p.co = (x, y, z, 1)
    obj = bpy.data.objects.new(name, cu)
    scene.collection.objects.link(obj)
    cu.materials.append(steel)
    return obj


# The pin: a foot sunk under the collar, a coil spring, the long needle to a point in its catch.
y = 0.06
wire('foot', [(-0.79, y, 0.03), (-0.71, y, 0.05), (-0.64, y, 0.06)])
coil = []
turns, x0, x1, rc = 3.5, -0.64, -0.53, 0.032
for i in range(int(turns * 24) + 1):
    t = i / (turns * 24)
    a = t * turns * 2 * math.pi
    coil.append((x0 + (x1 - x0) * t, y + rc * math.sin(a), 0.06 + rc * math.cos(a)))
wire('coil', coil, 0.012)
wire('needle', [(-0.53, y, 0.092), (-0.4, y - 0.004, 0.086), (0.62, y - 0.03, 0.06)], 0.016)
bpy.ops.mesh.primitive_cone_add(radius1=0.016, radius2=0.0005, depth=0.07, location=(0.655, y - 0.031, 0.06), rotation=(0, math.pi / 2, -0.03))
tip = bpy.context.active_object
tip.data.materials.append(steel)
wire('catch', [(0.7, y - 0.06, 0.045), (0.69, y - 0.035, 0.075), (0.69, y - 0.005, 0.075), (0.7, y + 0.015, 0.045)], 0.012)

# Light: a lamp top-left (as on the front), a weak fill; a dim world.
light = bpy.data.lights.new('key', 'AREA')
light.energy = 520
light.size = 3
key = bpy.data.objects.new('key', light)
key.location = (-2.5, 2.5, 4)
scene.collection.objects.link(key)
key.constraints.new('TRACK_TO').target = scene.collection.objects['plate']
fill = bpy.data.lights.new('fill', 'AREA')
fill.energy = 160
fill.size = 4
f = bpy.data.objects.new('fill', fill)
f.location = (3, -2, 3)
scene.collection.objects.link(f)
f.constraints.new('TRACK_TO').target = scene.collection.objects['plate']
world = bpy.data.worlds.new('w')
scene.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.55, 0.55, 0.57, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.4

# Ink: thin lines along the silhouettes and creases, in the interface's ink colour.
scene.render.use_freestyle = True
scene.render.line_thickness_mode = 'ABSOLUTE'
scene.render.line_thickness = 1.0
vl = scene.view_layers[0]
vl.use_freestyle = True
fs = vl.freestyle_settings
ls = fs.linesets[0] if len(fs.linesets) else fs.linesets.new('ink')
ls.select_silhouette = True
ls.select_border = True
ls.select_crease = True
fs.crease_angle = math.radians(150)
if ls.linestyle is None:
    ls.linestyle = bpy.data.linestyles.new('ink')
ls.linestyle.color = (0.17, 0.16, 0.15)
ls.linestyle.alpha = 0.8
ls.linestyle.thickness = 1.3

cam_data = bpy.data.cameras.new('cam')
cam_data.type = 'ORTHO'
cam_data.ortho_scale = 2.0
cam = bpy.data.objects.new('cam', cam_data)
cam.location = (0, 0, 5)
scene.collection.objects.link(cam)
scene.camera = cam

scene.render.filepath = out
bpy.ops.render.render(write_still=True)
