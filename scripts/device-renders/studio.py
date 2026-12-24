"""
Studio kit for NexMap's device renders: materials, part builders, lighting, cameras.

Conventions (every model relies on these)
  - 1 unit = 100 mm. The model stands on z=0, is centred on x=y=0, and its FRONT faces -Y.
  - Real proportions, real details. Vendor-neutral: no logos, no brand names, no brand-
    identifying designs.
  - Renders are shown at 60-100 px on light AND dark canvases, so silhouettes must read:
    exaggerate small parts (ports, LEDs, vents) by ~1.3-1.8x, and avoid pure-black bodies.
"""
import math
import os
import random

import bpy
import numpy as np
from mathutils import Matrix, Vector

# ── Scene ───────────────────────────────────────────────────────────────────


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _MATS.clear()
    _MESHES.clear()


_MATS = {}
_MESHES = {}


def _link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


# ── Materials (cached by name + arguments) ──────────────────────────────────


def hexc(h):
    """sRGB '#rrggbb' → linear RGBA."""
    h = h.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(h[i : i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1.0)


def _principled(key):
    m = bpy.data.materials.new(key)
    m.use_nodes = True
    return m, m.node_tree, m.node_tree.nodes['Principled BSDF']


def _bump(nt, bsdf, scale, strength, stretch=None):
    tex = nt.nodes.new('ShaderNodeTexNoise')
    tex.inputs['Scale'].default_value = scale
    tex.inputs['Detail'].default_value = 4
    coord = nt.nodes.new('ShaderNodeTexCoord')
    if stretch:
        mp = nt.nodes.new('ShaderNodeMapping')
        mp.inputs['Scale'].default_value = stretch
        nt.links.new(coord.outputs['Object'], mp.inputs['Vector'])
        nt.links.new(mp.outputs['Vector'], tex.inputs['Vector'])
    else:
        nt.links.new(coord.outputs['Object'], tex.inputs['Vector'])
    b = nt.nodes.new('ShaderNodeBump')
    b.inputs['Strength'].default_value = strength
    b.inputs['Distance'].default_value = 0.01
    nt.links.new(tex.outputs['Fac'], b.inputs['Height'])
    nt.links.new(b.outputs['Normal'], bsdf.inputs['Normal'])


def paint(color='#3a434f', rough=0.42, metal=0.35):
    """Powder-coated steel: the default for chassis."""
    k = f'paint{color}{rough}{metal}'
    if k not in _MATS:
        m, nt, b = _principled(k)
        b.inputs['Base Color'].default_value = hexc(color)
        b.inputs['Roughness'].default_value = rough
        b.inputs['Metallic'].default_value = metal
        _bump(nt, b, 60, 0.06)
        _MATS[k] = m
    return _MATS[k]


def metal(color='#c3cad3', rough=0.28, brushed=True):
    """Bare / brushed metal: ears, handles, cages, screws."""
    k = f'metal{color}{rough}{brushed}'
    if k not in _MATS:
        m, nt, b = _principled(k)
        b.inputs['Base Color'].default_value = hexc(color)
        b.inputs['Roughness'].default_value = rough
        b.inputs['Metallic'].default_value = 1.0
        if brushed:
            _bump(nt, b, 14, 0.12, (1, 60, 60))
        _MATS[k] = m
    return _MATS[k]


def plastic(color='#e8ecf1', rough=0.35, coat=0.15):
    k = f'plastic{color}{rough}{coat}'
    if k not in _MATS:
        m, _, b = _principled(k)
        b.inputs['Base Color'].default_value = hexc(color)
        b.inputs['Roughness'].default_value = rough
        b.inputs['Coat Weight'].default_value = coat
        b.inputs['Coat Roughness'].default_value = 0.2
        _MATS[k] = m
    return _MATS[k]


def glass(color='#dff1ff', rough=0.05, alpha=0.35):
    """Tinted translucent shell (no refraction, so what's inside stays readable)."""
    k = f'glass{color}{rough}{alpha}'
    if k not in _MATS:
        m, _, b = _principled(k)
        b.inputs['Base Color'].default_value = hexc(color)
        b.inputs['Roughness'].default_value = rough
        b.inputs['Alpha'].default_value = alpha
        b.inputs['Coat Weight'].default_value = 0.6
        _MATS[k] = m
    return _MATS[k]


def glow(color='#3df58b', strength=1.7):
    """Emitters: LEDs, screens, light pipes."""
    k = f'glow{color}{strength}'
    if k not in _MATS:
        m, _, b = _principled(k)
        b.inputs['Base Color'].default_value = hexc(color)
        b.inputs['Emission Color'].default_value = hexc(color)
        b.inputs['Emission Strength'].default_value = strength
        _MATS[k] = m
    return _MATS[k]


def cavity():
    """The inside of a hole: port mouths, vents."""
    return paint('#0a0d12', 0.8, 0.0)


# ── Parts ───────────────────────────────────────────────────────────────────


def mesh_obj(name, verts, faces, mat, loc=(0, 0, 0), rot=(0, 0, 0), smooth=False):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    if smooth:
        me.shade_smooth()
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    o.location = loc
    o.rotation_euler = rot
    return _link(o)


def box(size, loc, mat, bevel=0.012, seg=3, rot=(0, 0, 0)):
    """Bevelled box; `loc` is its centre. Same-size boxes share a mesh, so arrays are cheap."""
    key = ('box', tuple(round(s, 5) for s in size), bevel, seg, mat.name)
    if key not in _MESHES:
        x, y, z = (s / 2 for s in size)
        v = [(i * x, j * y, k * z) for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)]
        f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
        me = bpy.data.meshes.new('box')
        me.from_pydata(v, [], f)
        me.materials.append(mat)
        _MESHES[key] = me
    o = _link(bpy.data.objects.new('box', _MESHES[key]))
    o.location = loc
    o.rotation_euler = rot
    if bevel:
        b = o.modifiers.new('bevel', 'BEVEL')
        b.width = min(bevel, min(size) * 0.45)
        b.segments = seg
        b.harden_normals = False
        o.modifiers.new('wn', 'WEIGHTED_NORMAL')
        o.data.shade_smooth()
    return o


def cyl(r, h, loc, mat, axis='z', bevel=0.01, r2=None, verts=48, seg=2):
    """Cylinder / cone frustum (r at the bottom, r2 at the top) centred on `loc`."""
    r2 = r if r2 is None else r2
    vs, fs = [], []
    for i in range(verts):
        a = 2 * math.pi * i / verts
        vs += [(r * math.cos(a), r * math.sin(a), -h / 2), (r2 * math.cos(a), r2 * math.sin(a), h / 2)]
    for i in range(verts):
        j = (i + 1) % verts
        fs.append((2 * i, 2 * j, 2 * j + 1, 2 * i + 1))
    fs.append(tuple(2 * i for i in reversed(range(verts))))
    fs.append(tuple(2 * i + 1 for i in range(verts)))
    rot = {'z': (0, 0, 0), 'x': (0, math.pi / 2, 0), 'y': (math.pi / 2, 0, 0)}[axis]
    o = mesh_obj('cyl', vs, fs, mat, loc, rot)
    if bevel:
        b = o.modifiers.new('bevel', 'BEVEL')
        b.width = min(bevel, h * 0.45, max(min(r, r2), 0.002) * 0.45)
        b.segments = seg
        b.limit_method = 'ANGLE'
        b.angle_limit = math.radians(50)
        o.modifiers.new('wn', 'WEIGHTED_NORMAL')
    o.data.shade_smooth()
    return o


def sphere(r, loc, mat, scale=(1, 1, 1), seg=48):
    vs, fs, rings = [(0, 0, r)], [], seg // 2
    for i in range(1, rings):
        t = math.pi * i / rings
        for j in range(seg):
            p = 2 * math.pi * j / seg
            vs.append((r * math.sin(t) * math.cos(p), r * math.sin(t) * math.sin(p), r * math.cos(t)))
    vs.append((0, 0, -r))
    for j in range(seg):
        fs.append((0, 1 + j, 1 + (j + 1) % seg))
    for i in range(rings - 2):
        for j in range(seg):
            a, b = 1 + i * seg, 1 + (i + 1) * seg
            fs.append((a + j, b + j, b + (j + 1) % seg, a + (j + 1) % seg))
    last = len(vs) - 1
    for j in range(seg):
        fs.append((last, last - seg + (j + 1) % seg, last - seg + j))
    o = mesh_obj('sphere', vs, fs, mat, loc, smooth=True)
    o.scale = scale
    return o


def torus(R, r, loc, mat, axis='z', seg=64, ring=16):
    vs, fs = [], []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        for j in range(ring):
            b = 2 * math.pi * j / ring
            q = R + r * math.cos(b)
            vs.append((q * math.cos(a), q * math.sin(a), r * math.sin(b)))
    for i in range(seg):
        for j in range(ring):
            fs.append((i * ring + j, ((i + 1) % seg) * ring + j, ((i + 1) % seg) * ring + (j + 1) % ring, i * ring + (j + 1) % ring))
    rot = {'z': (0, 0, 0), 'x': (0, math.pi / 2, 0), 'y': (math.pi / 2, 0, 0)}[axis]
    return mesh_obj('torus', vs, fs, mat, loc, rot, smooth=True)


def tube(points, r, mat, smooth=True):
    """A round cord/pipe/handle through the points."""
    cu = bpy.data.curves.new('tube', 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = r
    cu.bevel_resolution = 6
    cu.use_fill_caps = True
    sp = cu.splines.new('BEZIER' if smooth else 'POLY')
    pts = sp.bezier_points if smooth else sp.points
    pts.add(len(points) - 1)
    for p, co in zip(pts, points):
        if smooth:
            p.co = co
            p.handle_left_type = p.handle_right_type = 'AUTO'
        else:
            p.co = (*co, 1)
    cu.materials.append(mat)
    return _link(bpy.data.objects.new('tube', cu))


def text(s, size, loc, mat, rot=(math.pi / 2, 0, 0), depth=0.002, align='CENTER'):
    """Raised lettering; default orientation reads from the front (-Y)."""
    cu = bpy.data.curves.new('text', 'FONT')
    cu.body = s
    cu.size = size
    cu.extrude = depth
    cu.align_x = align
    cu.align_y = 'CENTER'
    cu.materials.append(mat)
    o = _link(bpy.data.objects.new('text', cu))
    o.location = loc
    o.rotation_euler = rot
    return o


# ── Hardware details. `y` is the front surface they sit on (front = -Y). ────


def led(x, z, y, color='#3df58b', r=0.014, strength=1.9):
    return cyl(r, 0.012, (x, y - 0.004, z), glow(color, strength), axis='y', bevel=0.003, verts=20)


def rj45(x, z, y, w=0.15, h=0.13, link='#3df58b', shell=None):
    """A shielded jack: metal bezel, deep mouth, clip notch, gold contacts, link LED."""
    shell = shell or metal('#aab3bf', 0.3, False)
    t = w * 0.1
    for dx in (-1, 1):
        box((t, 0.05, h), (x + dx * (w - t) / 2, y - 0.012, z), shell, 0.004, 1)
    for dz in (-1, 1):
        box((w, 0.05, t), (x, y - 0.012, z + dz * (h - t) / 2), shell, 0.004, 1)
    box((w - t * 1.6, 0.02, h - t * 1.6), (x, y - 0.002, z), cavity(), 0)
    box((w * 0.5, 0.012, h * 0.1), (x, y - 0.016, z + h * 0.26), metal('#d8a531', 0.3, False), 0)
    if link:
        box((w * 0.2, 0.012, h * 0.13), (x - w * 0.27, y - 0.034, z - h * 0.5 + t), glow(link, 1.9), 0.002, 1)


def sfp(x, z, y, w=0.19, h=0.13, module=False):
    """An SFP cage; `module` fills it with a transceiver and its blue latch."""
    shell = metal('#c9d0d9', 0.24, False)
    t = 0.012
    for dx in (-1, 1):
        box((t, 0.07, h), (x + dx * (w - t) / 2, y - 0.02, z), shell, 0.003, 1)
    for dz in (-1, 1):
        box((w, 0.07, t), (x, y - 0.02, z + dz * (h - t) / 2), shell, 0.003, 1)
    box((w - t * 2, 0.02, h - t * 2), (x, y - 0.003, z), cavity(), 0)
    if module:
        box((w * 0.8, 0.1, h * 0.66), (x, y - 0.05, z), metal('#b8c0ca', 0.3, False), 0.006, 2)
        box((w * 0.5, 0.03, h * 0.16), (x, y - 0.11, z + h * 0.16), plastic('#2f7bf6'), 0.004, 2)


def vent_slots(x0, x1, z0, z1, y, n, mat=None):
    """Vertical ventilation slots across a front panel area."""
    w = (x1 - x0) / n
    for i in range(n):
        box((w * 0.5, 0.012, z1 - z0), (x0 + w * (i + 0.5), y - 0.001, (z0 + z1) / 2), mat or cavity(), 0.003, 1)


def top_vents(x0, x1, y0, y1, z, nx, ny, mat=None):
    """Slot grid cut into a top cover."""
    dx, dy = (x1 - x0) / nx, (y1 - y0) / ny
    for i in range(nx):
        for j in range(ny):
            box((dx * 0.62, dy * 0.4, 0.008), (x0 + dx * (i + 0.5), y0 + dy * (j + 0.5), z), mat or cavity(), 0.002, 1)


def screw(x, z, y, r=0.03):
    cyl(r, 0.02, (x, y - 0.008, z), metal('#cfd6de', 0.25, False), axis='y', bevel=0.005, verts=24)
    box((r * 1.2, 0.006, r * 0.25), (x, y - 0.019, z), cavity(), 0)


def rack_ears(half_w, h, y, mat=None):
    """Mounting flanges with screws, either side of a rack chassis of half-width half_w."""
    mat = mat or metal('#b4bcc7', 0.34)
    for s in (-1, 1):
        box((0.22, 0.03, h), (s * (half_w + 0.11), y + 0.015, h / 2), mat, 0.008, 2)
        for z in (h * 0.24, h * 0.76):
            screw(s * (half_w + 0.12), z, y, min(0.034, h * 0.1))


def rubber_feet(x, y, r=0.09, h=0.05):
    for i in (-1, 1):
        for j in (-1, 1):
            cyl(r, h, (i * x, j * y, h / 2), plastic('#1b2027', 0.8, 0), bevel=0.012)


def fan(x, z, y, r=0.4, blades=7, axis_mat=None):
    """A guarded fan in a front/rear panel."""
    box((r * 2.16, 0.03, r * 2.16), (x, y, z), paint('#20262e', 0.5, 0.1), 0.02, 2)
    cyl(r * 0.98, 0.02, (x, y - 0.012, z), cavity(), axis='y', bevel=0)
    for i in range(blades):
        a = 2 * math.pi * i / blades
        o = box((r * 0.74, 0.012, r * 0.34), (x + math.cos(a) * r * 0.56, y - 0.03, z + math.sin(a) * r * 0.56), plastic('#4a5563', 0.4), 0.01, 1)
        o.rotation_euler = (math.radians(24), -a, 0)
    cyl(r * 0.25, 0.04, (x, y - 0.036, z), axis_mat or plastic('#5b6675', 0.35), axis='y', bevel=0.01)
    for k in (0.45, 0.72, 0.97):
        torus(r * k, 0.009, (x, y - 0.062, z), metal('#c5ccd5', 0.25, False), axis='y', ring=8)


# ── Lighting, camera, render ────────────────────────────────────────────────


def _area(loc, target, size, power, color, shadow=False):
    li = bpy.data.lights.new('area', 'AREA')
    li.shape = 'RECTANGLE'
    li.size, li.size_y = size
    li.energy = power
    li.color = color
    li.use_shadow = shadow  # only key + top: rim shadows fall toward the viewer and make things float
    o = _link(bpy.data.objects.new('area', li))
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    return o


def _bounds():
    """World-space vertices of everything visible, after modifiers. (Not `bound_box`: for
    curves and text it covers control handles too, which left models floating.)"""
    dg = bpy.context.evaluated_depsgraph_get()
    pts = []
    for o in bpy.context.scene.objects:
        if o.type in ('MESH', 'CURVE', 'FONT') and not o.hide_render:
            e = o.evaluated_get(dg)
            me = e.to_mesh()
            step = max(1, len(me.vertices) // 400) if o.type == 'FONT' else 1
            pts += [e.matrix_world @ v.co for v in list(me.vertices)[::step]]
            e.to_mesh_clear()
    return pts


# azimuth is measured from the front (-Y) toward +X; both cameras are orthographic.
VIEWS = {'hero': (28, 24), 'iso': (45, 30)}
FILL = 0.74  # share of the frame the model spans; the margin is where shadows fade out


def _finish(raw, path):
    """Fade the outer margin (a shadow cut off by the frame reads as a hard line) → WebP."""
    img = bpy.data.images.load(raw)
    n = img.size[0]
    px = np.empty(n * n * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(n, n, 4)
    edge = np.minimum(np.arange(n), np.arange(n)[::-1]) / (n * (1 - FILL) / 2 * 1.05)
    ramp = np.clip(edge, 0, 1)
    ramp = ramp * ramp * (3 - 2 * ramp)
    px[..., 3] *= np.minimum(ramp[None, :], ramp[:, None])
    img.pixels.foreach_set(px.ravel())
    img.file_format = 'WEBP'
    img.filepath_raw = path
    img.save(quality=90)
    bpy.data.images.remove(img)
    os.remove(raw)


def render(path_for, views=('hero', 'iso'), px=512, samples=192):
    """Light, frame and render the current model. Returns {view: metadata}."""
    sc = bpy.context.scene
    pts = _bounds()
    lo = Vector([min(p[i] for p in pts) for i in range(3)])
    hi = Vector([max(p[i] for p in pts) for i in range(3)])
    ctr = (lo + hi) / 2
    R = max((hi - lo).length / 2, 0.01)

    sc.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for dev in ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI'):
        try:
            prefs.compute_device_type = dev
        except TypeError:
            continue
        prefs.get_devices()
        gpus = [d for d in prefs.devices if d.type == dev]
        if gpus:
            for d in prefs.devices:
                d.use = d.type == dev
            sc.cycles.device = 'GPU'
            break
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 8
    sc.cycles.film_transparent_glass = True
    sc.render.film_transparent = True
    sc.render.resolution_x = sc.render.resolution_y = px
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'Khronos PBR Neutral'  # keeps LEDs and paint colours saturated
    sc.view_settings.exposure = -0.1

    w = bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs[0].default_value = (0.72, 0.8, 0.92, 1)
    bg.inputs[1].default_value = 0.45

    # Contact shadow only: a catcher big enough for a soft pool under the model.
    catcher = mesh_obj('ground', [(-9 * R, -9 * R, 0), (9 * R, -9 * R, 0), (9 * R, 9 * R, 0), (-9 * R, 9 * R, 0)], [(0, 1, 2, 3)], paint('#ffffff', 1, 0))
    catcher.location = (ctr.x, ctr.y, lo.z)
    catcher.is_shadow_catcher = True

    cam_d = bpy.data.cameras.new('cam')
    cam_d.type = 'ORTHO'
    cam = _link(bpy.data.objects.new('cam', cam_d))
    sc.camera = cam
    out = {}
    lights = []
    for v in views:
        az, el = (math.radians(a) for a in VIEWS[v])
        d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
        cam.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
        rot = cam.rotation_euler.to_matrix()
        right, up = rot @ Vector((1, 0, 0)), rot @ Vector((0, 1, 0))
        xs, ys = [p.dot(right) for p in pts], [p.dot(up) for p in pts]
        span = max(max(xs) - min(xs), max(ys) - min(ys)) / FILL
        cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
        cam.location = right * cx + up * cy + d * (ctr.dot(d) + 12 * R)
        cam_d.ortho_scale = span
        cam_d.clip_end = 100 * R

        # Lights travel with the camera, so every render of the set is lit alike.
        for o in lights:
            bpy.data.objects.remove(o)
        flat = Vector((d.x, d.y, 0)).normalized()
        side = Vector((right.x, right.y, 0)).normalized()
        at = lambda f, s, z: ctr + (flat * f + side * s + Vector((0, 0, z))) * R
        e = R * R
        lights = [
            _area(at(1.6, -2.2, 3.0), ctr, (2.6 * R, 2.6 * R), 135 * e, (1, 0.97, 0.93), True),  # key
            _area(at(2.8, 2.4, 0.9), ctr, (2.4 * R, 3 * R), 55 * e, (0.86, 0.93, 1)),  # fill
            _area(at(-2.4, 1.8, 2.2), ctr, (1.2 * R, 3 * R), 95 * e, (0.8, 0.9, 1)),  # rim: lifts dark gear off a dark canvas
            _area(at(-2.2, -2.2, 1.6), ctr, (0.8 * R, 3 * R), 55 * e, (1, 1, 1)),
            _area(at(0, 0, 4.2), ctr, (3 * R, 3 * R), 75 * e, (1, 1, 1), True),  # top
        ]
        raw = path_for(v) + '.png'
        sc.render.filepath = raw
        bpy.ops.render.render(write_still=True)
        _finish(raw, path_for(v))

        # Where things are inside the square image, as fractions from the top-left.
        fx = lambda x: round((x - cx) / span + 0.5, 4)
        fy = lambda y: round(0.5 - (y - cy) / span, 4)
        base = Vector((ctr.x, ctr.y, lo.z))
        out[v] = {
            'left': fx(min(xs)), 'right': fx(max(xs)), 'top': fy(max(ys)), 'bottom': fy(min(ys)),
            'baseX': fx(base.dot(right)), 'baseY': fy(base.dot(up)),
        }
    return out
