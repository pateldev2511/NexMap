"""Endpoints and workloads: desks, printers, sensors, cameras, storage, VMs, containers, databases."""
from studio import *

# ── Local helpers ───────────────────────────────────────────────────────────


def lit(color, strength=1.0, rough=0.25):
    """A screen pixel: black glass that emits. Unlike glow(), room light can't wash it out."""
    k = f'lit{color}{strength}{rough}'
    m = bpy.data.materials.get(k)
    if not m:
        m = bpy.data.materials.new(k)
        m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (0.004, 0.005, 0.007, 1)
        b.inputs['Roughness'].default_value = rough
        b.inputs['Specular IOR Level'].default_value = 0.22
        b.inputs['Emission Color'].default_value = hexc(color)
        b.inputs['Emission Strength'].default_value = strength
    return m


def group(build, loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0):
    """Run build() in its own space, then place everything it made."""
    from mathutils import Euler

    before = set(bpy.data.objects)
    build()
    m = Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Scale(scale, 4)
    for o in set(bpy.data.objects) - before:
        o.matrix_basis = m @ o.matrix_basis


def prism(outline, h, loc, mat, bevel=0.03, seg=3, rot=(0, 0, 0), angle=40):
    """Extrude a counter-clockwise XY outline upward; `loc` is the centre of its bottom face."""
    n = len(outline)
    vs = [(x, y, 0) for x, y in outline] + [(x, y, h) for x, y in outline]
    fs = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    fs += [tuple(reversed(range(n))), tuple(range(n, 2 * n))]
    o = mesh_obj('prism', vs, fs, mat, loc, rot)
    if bevel:
        b = o.modifiers.new('bevel', 'BEVEL')
        b.width = bevel
        b.segments = seg
        b.limit_method = 'ANGLE'
        b.angle_limit = math.radians(angle)
        o.modifiers.new('wn', 'WEIGHTED_NORMAL')
    o.data.shade_smooth()
    return o


def rrect(w, d, r, n=10):
    """Rounded-rectangle outline."""
    pts = []
    for cx, cy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((cx * (w / 2 - r) + r * math.cos(a), cy * (d / 2 - r) + r * math.sin(a)))
    return pts


def arc(r0, r1, a0, a1, loc, mat, n=48):
    """Flat ring segment facing the front; degrees, counter-clockwise from +X."""
    vs, fs = [], []
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        vs += [(r0 * math.cos(a), 0, r0 * math.sin(a)), (r1 * math.cos(a), 0, r1 * math.sin(a))]
    for i in range(n):
        fs.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
    return mesh_obj('arc', vs, fs, mat, loc)


def pixels(y):
    """Returns rect(x, z, w, h, colour, layer): a UI element, x/z its lower-left corner."""

    def rect(x, z, w, h, color, layer=1, strength=1.0):
        box((w, 0.004, h), (x + w / 2, y - layer * 0.005, z + h / 2), lit(color, strength), 0)

    return rect


def corrugated(length, height, n, depth, mat, loc, rot=(0, 0, 0)):
    """Trapezoidal sheet in the XZ plane, ribs vertical, bulging toward -Y; `loc` = centre."""
    p = length / n
    prof = []
    for i in range(n):
        x = -length / 2 + i * p
        prof += [(x + p * 0.0, 0), (x + p * 0.3, 0), (x + p * 0.45, -depth), (x + p * 0.85, -depth)]
    prof.append((length / 2, 0))
    vs = [(x, y, z) for x, y in prof for z in (-height / 2, height / 2)]
    fs = [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(len(prof) - 1)]
    return mesh_obj('corr', vs, fs, mat, loc, rot)


# ── Models ──────────────────────────────────────────────────────────────────


def end_user():
    """Desktop workstation: slim monitor mid-task, keyboard, mouse."""
    W, H, zc, my = 4.9, 2.95, 2.4, 0.55
    alu, dark = metal('#c6cdd6', 0.32), plastic('#2a323d', 0.4)

    def monitor():
        box((W, 0.14, H), (0, 0, 0), alu, 0.05, 4)
        box((W - 0.04, 0.05, H - 0.04), (0, -0.07, 0), dark, 0.02)
        y = -0.098
        r = pixels(y)
        sw, sh = W - 0.2, H - 0.22
        x0, z0 = -sw / 2, -sh / 2 + 0.02
        r(x0, z0, sw, sh, '#1d5fd0', 0)
        for i in range(7):  # wallpaper: soft diagonal-ish bands
            r(x0, z0 + sh * i / 7, sw, sh / 7, ('#2747b8', '#2a55c4', '#2b64d0', '#2c74da', '#2f86e2', '#3598e8', '#3ea9ec')[i], 1)
        r(x0, z0, sw, 0.2, '#101a2c', 2)
        for i, c in enumerate(('#4aa8ff', '#ffb224', '#3df58b', '#ff6b6b', '#c4b5fd')):
            r(-0.62 + i * 0.26, z0 + 0.04, 0.15, 0.12, c, 3)
        # back window: a code editor
        ex, ez, ew, eh = 0.62, z0 + 0.42, 1.6, 1.95
        r(ex, ez, ew, eh, '#172033', 3)
        r(ex, ez + eh - 0.14, ew, 0.14, '#2b3853', 4)
        for i, c in enumerate(('#ff6b6b', '#ffb224', '#3df58b')):
            r(ex + ew - 0.36 + i * 0.1, ez + eh - 0.1, 0.06, 0.06, c, 5)
        for i in range(10):
            ind = (0, 1, 2, 2, 1, 0, 1, 2, 1, 0)[i] * 0.12
            z = ez + eh - 0.33 - i * 0.165
            a, b = (0.3, 0.42, 0.25, 0.36, 0.5)[i % 5], (0.4, 0.2, 0.45, 0.3, 0.15)[i % 5]
            r(ex + 0.72 + ind - 0.1, z, a, 0.07, ('#c4b5fd', '#5fc3ff', '#5fe3a1')[i % 3], 4)
            r(ex + 0.68 + ind + a, z, b * 0.6, 0.07, ('#8ea3c4', '#ffb86b')[i % 2], 4)
        # front window: a dashboard
        wx, wz, ww, wh = x0 + 0.24, z0 + 0.34, 3.0, 2.12
        r(wx - 0.03, wz - 0.03, ww + 0.06, wh + 0.06, '#1b3c86', 6)
        r(wx, wz, ww, wh, '#f1f5fa', 7)
        r(wx, wz + wh - 0.18, ww, 0.18, '#d5deea', 8)
        for i, c in enumerate(('#ff6b6b', '#ffb224', '#2fcf78')):
            r(wx + 0.08 + i * 0.13, wz + wh - 0.125, 0.075, 0.075, c, 9)
        r(wx, wz, 0.62, wh - 0.18, '#22314d', 8)
        for i in range(6):
            r(wx + 0.09, wz + wh - 0.42 - i * 0.24, 0.44, 0.11, '#4aa8ff' if i == 1 else '#5d7196', 9)
        cx = wx + 0.74
        for i, c in enumerate(('#2f7bf6', '#12b886', '#f59f00')):
            r(cx + i * 0.74, wz + wh - 0.62, 0.66, 0.34, c, 8)
            r(cx + 0.07 + i * 0.74, wz + wh - 0.42, 0.3, 0.06, '#ffffff', 9)
            r(cx + 0.07 + i * 0.74, wz + wh - 0.55, 0.42, 0.07, '#e4f1ff', 9)
        r(cx, wz + 0.1, 1.4, 1.3, '#ffffff', 8)
        for i in range(4):
            r(cx + 0.07, wz + 0.4 + i * 0.27, 1.26, 0.014, '#cdd8e6', 9)
        for i, h in enumerate((0.36, 0.55, 0.46, 0.78, 0.66, 0.98, 1.1)):
            r(cx + 0.1 + i * 0.18, wz + 0.17, 0.12, h, '#2f7bf6' if i % 2 else '#74b3ff', 10)
        r(cx + 1.48, wz + 0.1, 0.66, 1.3, '#ffffff', 8)
        dy = y - 0.052
        for a0, a1, c in ((90, 250, '#7c5cf5'), (250, 360, '#12b886'), (0, 90, '#f59f00')):
            arc(0.13, 0.26, a0, a1, (cx + 1.81, dy, wz + 1.06), lit(c))
        for i in range(4):
            r(cx + 1.56, wz + 0.2 + i * 0.13, (0.5, 0.36, 0.44, 0.3)[i], 0.06, '#aebccf', 9)
        led(W / 2 - 0.14, -H / 2 + 0.055, -0.095, '#3df58b', 0.022)

    group(monitor, (0, my, zc), (math.radians(-4), 0, 0))
    # stand
    prism(rrect(1.9, 1.25, 0.22), 0.09, (0, my + 0.25, 0), alu, 0.025)
    box((0.62, 0.13, 2.1), (0, my + 0.36, 1.12), alu, 0.04, rot=(math.radians(3), 0, 0))
    box((0.9, 0.24, 0.9), (0, my + 0.2, 2.3), dark, 0.05)

    def keyboard():
        box((3.3, 1.15, 0.1), (0, 0, 0.08), alu, 0.04, 4)
        key, acc = plastic('#f4f6f9', 0.45), plastic('#2f7bf6', 0.4)
        p = 0.236
        for j in range(5):
            z, yy = 0.165, 0.44 - j * 0.213
            if j < 4:
                for i in range(13):
                    first = i == 0 and j == 0
                    box((p * 0.84, 0.18, 0.09), (-1.416 + i * p, yy, z), acc if first or (i == 12 and j == 2) else (plastic('#aeb8c5', 0.45) if i in (0, 12) else key), 0.025, 2)
            else:
                for x, w in ((-1.3, 0.43), (-0.83, 0.43), (0.12, 1.4), (1.07, 0.43), (1.42, 0.2)):
                    box((w, 0.18, 0.09), (x, yy, z), key if w > 1 else plastic('#aeb8c5', 0.45), 0.025, 2)

    group(keyboard, (-0.2, -0.95, 0))
    sphere(1, (1.9, -0.95, 0.17), plastic('#f4f6f9', 0.3), (0.3, 0.47, 0.17))
    cyl(0.07, 0.06, (1.9, -1.13, 0.3), plastic('#2f7bf6'), axis='x', bevel=0.015)


def printer():
    """Office multifunction: two paper drawers, in-body exit with a sheet, scanner, tilted panel."""
    W, D = 3.3, 2.9
    y = -D / 2
    white, grey, slate = plastic('#dde2e9', 0.45), plastic('#a9b5c3', 0.45), plastic('#465264', 0.42)
    box((W - 0.16, D - 0.16, 0.14), (0, 0, 0.07), slate, 0.02)
    box((W, D, 1.62), (0, 0, 0.93), white, 0.07, 4)
    for i in range(2):  # paper drawers
        z = 0.46 + i * 0.54
        box((W - 0.14, 0.09, 0.48), (0, y - 0.02, z), grey, 0.035)
        box((1.15, 0.03, 0.17), (0, y - 0.062, z + 0.09), paint('#2b333e', 0.6, 0), 0.05)
        box((1.05, 0.05, 0.05), (0, y - 0.07, z + 0.165), white, 0.015)
        box((0.09, 0.012, 0.26), (W / 2 - 0.3, y - 0.068, z), cavity(), 0.01)
        box((0.06, 0.014, 0.17 - i * 0.06), (W / 2 - 0.3, y - 0.072, z - 0.035 - i * 0.025), glow('#4aa8ff', 1.5), 0.008)
    box((W - 0.14, 0.05, 0.3), (0, y - 0.005, 1.53), white, 0.02)
    box((0.02, D * 0.62, 0.9), (W / 2 + 0.004, 0.2, 0.95), white, 0.008)  # side service door
    box((0.03, 0.5, 0.09), (W / 2 + 0.014, 0.2, 1.24), slate, 0.012)
    # exit bay: open to the front and right
    z0, zb = 1.74, 2.62
    box((W, D * 0.36, zb - z0 + 0.1), (0, D * 0.32, (z0 + zb) / 2), white, 0.03)
    box((0.42, D, zb - z0 + 0.1), (-W / 2 + 0.21, 0, (z0 + zb) / 2), white, 0.05)
    box((W - 0.56, 0.02, 0.7), (0.18, D * 0.14 - 0.008, 2.18), paint('#3a4452', 0.6, 0), 0.0)
    box((W - 0.5, D * 0.6, 0.03), (0.2, -0.45, z0 + 0.005), slate, 0.01)
    box((2.3, 0.05, 0.08), (0.2, D * 0.14 - 0.03, 2.27), cavity(), 0.01)

    paper = plastic('#ffffff', 0.7, 0)

    def sheet():
        for i in range(4):
            box((2.0 , 1.75, 0.022), ((i % 2) * 0.05, (i % 3) * 0.03, i * 0.026), paper, 0.004, 1, (0, 0, math.radians((i % 3 - 1) * 1.2)))
        t = 0.093
        box((1.5, 0.16, 0.004), (0.02, 0.0, t), plastic('#2f7bf6', 0.6, 0), 0)
        for k in range(4):
            box((1.5 - (k % 2) * 0.4, 0.05, 0.004), (0.02 - (k % 2) * 0.2, -0.2 - k * 0.13, t), plastic('#8a97a8', 0.6, 0), 0)

    group(sheet, (0.25, -0.62, z0 + 0.1), (math.radians(5), 0, 0))
    # scanner + document feeder
    box((W + 0.04, D + 0.04, 0.36), (0, 0, zb + 0.18), slate, 0.05)
    box((W, D - 0.06, 0.12), (0, 0.03, zb + 0.42), white, 0.04)
    box((1.35, D - 0.5, 0.42), (-W / 2 + 0.78, 0.15, zb + 0.66), white, 0.1, 5)
    box((0.9, 0.9, 0.006), (-W / 2 + 0.78, 0.1, zb + 0.872), grey, 0.002, 1)
    group(lambda: (
        box((1.65, D - 0.95, 0.07), (0.8, 0, 0), grey, 0.025),
        box((1.5, 1.45, 0.05), (0.66, 0, 0.062), paper, 0.006, 1),
        box((0.9, 0.12, 0.004), (0.85, 0.4, 0.089), plastic('#8a97a8', 0.6, 0), 0),
        box((0.9, 0.06, 0.004), (0.85, 0.18, 0.089), plastic('#aeb8c5', 0.6, 0), 0),
        box((0.9, 0.06, 0.004), (0.85, 0.02, 0.089), plastic('#aeb8c5', 0.6, 0), 0),
    ), (-W / 2 + 1.4, 0.15, zb + 0.62), (0, math.radians(-11), 0))
    # control panel on the scanner's front edge
    def panel():
        box((1.75, 0.13, 0.84), (0, 0, 0), plastic('#2c3541', 0.35), 0.05, 4)
        r = pixels(-0.07)
        r(-0.77, -0.33, 1.18, 0.66, '#1c6fe0', 0)
        r(-0.77, 0.2, 1.18, 0.13, '#0f3f8f', 1)
        for i, c in enumerate(('#ffffff', '#7ff0b8', '#ffd166')):
            r(-0.7 + i * 0.37, -0.09, 0.3, 0.22, c, 1)
            r(-0.7 + i * 0.37, -0.27, 0.3, 0.12, '#8ec5ff', 1)
        cyl(0.115, 0.05, (0.62, -0.075, 0.17), glow('#22d67a', 1.6), axis='y', bevel=0.015)
        for k in (-0.1, -0.26):
            for j in (0, 1):
                box((0.12, 0.04, 0.09), (0.54 + j * 0.16, -0.07, k), plastic('#dbe2ea'), 0.015)

    group(panel, (W / 2 - 1.0, y - 0.2, zb + 0.36), (math.radians(-38), 0, 0))
    box((1.1, 0.25, 0.24), (W / 2 - 1.0, y + 0.02, zb + 0.18), slate, 0.03)


def iot():
    """Smart gateway: rounded field box with a light ring, readout, stub antenna and screw terminals."""
    W, H, D = 2.5, 2.35, 1.0
    y = -D / 2
    white, slate = plastic('#e4e8ee', 0.4), plastic('#475467', 0.45)
    zc = 0.42 + H / 2
    up = (math.pi / 2, 0, 0)
    prism(rrect(W, H, 0.45), D * 0.46, (0, D / 2, zc), slate, 0.06, rot=up)
    prism(rrect(W - 0.05, H - 0.05, 0.43), 0.05, (0, 0.05, zc), plastic('#0fb5c9', 0.4), 0, rot=up)
    prism(rrect(W, H, 0.45), D * 0.5, (0, 0.02, zc), white, 0.13, 6, rot=up)
    f = 0.02 - D * 0.5
    # light ring around a round readout: gauge arc, temperature, level bars
    zr = zc + 0.1
    cyl(0.93, 0.04, (0, f - 0.005, zr), plastic('#b4bfcc', 0.4), axis='y', bevel=0.012, verts=96)
    torus(0.82, 0.075, (0, f - 0.03, zr), glow('#12c4e4', 1.0), axis='y', seg=96)
    cyl(0.71, 0.07, (0, f - 0.02, zr), plastic('#152033', 0.2, 0.6), axis='y', bevel=0.02, verts=96)
    arc(0.5, 0.61, -40, 220, (0, f - 0.06, zr), lit('#31415c'))
    arc(0.5, 0.61, 40, 220, (0, f - 0.064, zr), lit('#ffb224', 1.3))
    text('24°', 0.52, (0.04, f - 0.062, zr + 0.06), lit('#ffffff', 1.4))
    r = pixels(f - 0.056)
    for i in range(5):
        r(-0.23 + i * 0.1, zr - 0.43, 0.065, 0.08 + i * 0.03, '#3df58b' if i < 4 else '#3a4a66', 1)
    for i in range(3):
        led(-0.2 + i * 0.2, zc - 0.97, f - 0.002, ('#22d67a', '#22d67a', '#4aa8ff')[i], 0.042, 1.3)
    # side vents
    for i in range(6):
        box((0.03, 0.3, 0.09), (W / 2 - 0.003, 0.27, zc - 0.55 + i * 0.2), cavity(), 0.012, 1)
    # terminals along the bottom double as its stand
    box((W - 0.5, D - 0.1, 0.3), (0, 0, 0.36), slate, 0.03)
    box((W + 0.1, D + 0.35, 0.12), (0, 0, 0.06), slate, 0.04)
    n, p = 6, 0.3
    for i in range(n):
        x = (i - (n - 1) / 2) * p
        box((p * 0.94, 0.4, 0.34), (x, y - 0.03, 0.29), plastic('#2fae63', 0.4), 0.02)
        box((0.15, 0.03, 0.15), (x, y - 0.225, 0.25), cavity(), 0.01, 1)
        cyl(0.075, 0.03, (x, y - 0.13, 0.465), metal('#d9dfe6', 0.25, False), bevel=0.008)
    top = zc + H / 2
    cyl(0.16, 0.2, (0.72, 0.24, top + 0.07), metal('#d8b25a', 0.3, False), bevel=0.02)  # antenna
    cyl(0.165, 1.25, (0.72, 0.24, top + 0.78), slate, bevel=0.06, r2=0.12)
    cyl(0.172, 0.07, (0.72, 0.24, top + 0.3), plastic('#0fb5c9', 0.4), bevel=0.01)


def camera():
    """Bullet security camera on a swivel foot."""
    white, grey = plastic('#dfe4ea', 0.34, 0.4), plastic('#8b98a8', 0.4)
    R, L = 0.86, 2.5

    def head():
        cyl(R, L, (0, 0.1, 0), white, axis='y', bevel=0.12, verts=96, seg=5)
        cyl(R * 1.012, 0.1, (0, 0.78, 0), grey, axis='y', bevel=0.01, verts=96)
        cyl(R * 1.012, 0.07, (0, -0.72, 0), grey, axis='y', bevel=0.01, verts=96)
        f = 0.1 - L / 2
        cyl(R * 0.99, 0.16, (0, f + 0.02, 0), plastic('#5a6778', 0.35), axis='y', bevel=0.04, verts=96)
        cyl(R * 0.88, 0.05, (0, f - 0.05, 0), plastic('#141b25', 0.06, 1), axis='y', bevel=0.02, verts=96)
        g = f - 0.075
        for i in range(14):  # IR emitters
            a = 2 * math.pi * i / 14
            x, z = 0.615 * math.cos(a), 0.615 * math.sin(a)
            cyl(0.085, 0.02, (x, g - 0.004, z), metal('#aab4c0', 0.25, False), axis='y', bevel=0.006, verts=24)
            sphere(0.058, (x, g - 0.014, z), glow('#ff1f38', 0.75), (1, 0.6, 1), 20)
        # lens: machined barrel, stepped throat, coated glass
        cyl(0.46, 0.16, (0, g - 0.06, 0), metal('#8e99a8', 0.25, False), axis='y', bevel=0.03, verts=96)
        cyl(0.4, 0.02, (0, g - 0.142, 0), plastic('#0d131c', 0.3), axis='y', bevel=0, verts=96)
        for r, c in ((0.37, '#27344a'), (0.31, '#141d2c')):
            torus(r, 0.022, (0, g - 0.152, 0), plastic(c, 0.2, 1), axis='y', seg=96)
        sphere(0.3, (0, g - 0.13, 0), plastic('#1a3f9e', 0.04, 1), (1, 0.4, 1), 64)
        sphere(0.2, (0, g - 0.18, 0), plastic('#5b2fae', 0.04, 1), (1, 0.42, 1), 64)
        sphere(0.105, (0, g - 0.225, 0), plastic('#0a0f1c', 0.03, 1), (1, 0.45, 1), 48)
        sphere(0.05, (-0.12, g - 0.236, 0.13), lit('#dcefff', 1.6), (1, 0.3, 0.7), 20)
        # sun shield
        vs, fs, n = [], [], 40
        for i in range(n + 1):
            a = math.radians(12 + 156 * i / n)
            for rr in (R + 0.06, R + 0.12):
                for yy in (f - 0.32, 1.2):
                    vs.append((rr * math.cos(a), yy, rr * math.sin(a)))
        for i in range(n):
            k, j = 4 * i, 4 * i + 4
            fs += [(k + 2, k + 3, j + 3, j + 2), (k + 1, k, j, j + 1), (k, k + 2, j + 2, j), (k + 3, k + 1, j + 1, j + 3)]
        fs += [(0, 1, 3, 2), (4 * n + 2, 4 * n + 3, 4 * n + 1, 4 * n)]
        o = mesh_obj('shield', vs, fs, white, smooth=True)
        s = o.modifiers.new('es', 'EDGE_SPLIT')
        s.split_angle = math.radians(40)
        for yy in (-0.7, 0.85):  # spacers under the shield
            box((0.26, 0.14, 0.09), (0, yy, R + 0.02), grey, 0.02)
        for a in (38, 62, 118, 142):  # pressed stiffening ribs
            t = math.radians(a)
            tube([((R + 0.115) * math.cos(t), yy, (R + 0.115) * math.sin(t)) for yy in (f + 0.15, 0.95)], 0.028, white, smooth=False)
        for a in (24, 156):  # thumb screws fixing the shield
            t = math.radians(a)
            for yy in (-0.45, 0.6):
                sphere(0.075, ((R + 0.12) * math.cos(t), yy, (R + 0.12) * math.sin(t)), metal('#8f9baa', 0.3, False), seg=24)
        cyl(R * 0.72, 0.1, (0, 0.1 + L / 2 + 0.03, 0), grey, axis='y', bevel=0.03, verts=64)

    zc = 2.2
    group(head, (0, -0.1, zc), (math.radians(-3), 0, 0))
    # foot
    cyl(0.92, 0.17, (0, 0.2, 0.085), white, bevel=0.05, verts=96, seg=4)
    cyl(0.62, 0.1, (0, 0.2, 0.2), grey, bevel=0.03, verts=64)
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        cyl(0.06, 0.03, (0.77 * math.cos(a), 0.2 + 0.77 * math.sin(a), 0.172), metal('#9aa5b3', 0.3, False), bevel=0.008, verts=24)
    cyl(0.23, 0.75, (0, 0.2, 0.55), white, bevel=0.03, r2=0.19)
    sphere(0.33, (0, 0.2, 0.95), plastic('#5a6778', 0.35))
    cyl(0.4, 0.26, (0, 0.2, 1.22), white, bevel=0.05)
    cyl(0.055, 0.2, (0.34, 0.2, 0.95), metal('#9aa5b3', 0.3, False), axis='x', bevel=0.01)


def storage():
    """Drive array: a tall cabinet that is all caddies, teal latches."""
    W, H, D, z0 = 3.2, 3.55, 2.15, 0.16
    y = -D / 2
    body = paint('#5d6b7c', 0.4, 0.35)
    teal = plastic('#12b5b0', 0.32, 0.4)
    rubber_feet(W / 2 - 0.3, D / 2 - 0.3, 0.17, 0.2)
    box((W, D, H), (0, 0, z0 + H / 2), body, 0.06, 4)
    box((W - 0.12, 0.08, H - 0.12), (0, y - 0.02, z0 + H / 2), paint('#252d37', 0.5, 0.2), 0.03)
    f = y - 0.062
    cols, rows, cw, ch = 3, 5, 0.98, 0.545
    zb = z0 + 0.15
    tray, dark = metal('#c9d1da', 0.34), cavity()
    for j in range(rows):
        for i in range(cols):
            x, z = (i - 1) * cw, zb + ch * (j + 0.5)
            box((cw * 0.93, 0.09, ch * 0.87), (x, f - 0.02, z), tray, 0.025)
            for a in range(5):
                for b in range(2):
                    cyl(0.043, 0.01, (x - 0.31 + a * 0.115, f - 0.067, z - 0.04 + b * 0.13), dark, axis='y', bevel=0, verts=6)
            box((0.24, 0.07, ch * 0.72), (x + 0.32, f - 0.075, z), teal, 0.022)
            box((0.11, 0.012, 0.13), (x + 0.32, f - 0.112, z + 0.05), dark, 0.02, 1)
            for k, on in ((0, True), (1, (i * 5 + j * 3) % 4 != 0)):
                box((0.11, 0.02, 0.06), (x - 0.31 + k * 0.16, f - 0.066, z - 0.165), glow('#3df58b' if on else '#ffb224', 1.2), 0.01, 1)
    box((W - 0.24, 0.04, 0.05), (0, f - 0.012, z0 + H - 0.57), glow('#14d3cd', 1.2), 0.01, 1)
    # header: display, status bar, power
    zh = z0 + H - 0.32
    box((W - 0.24, 0.07, 0.42), (0, f - 0.01, zh), paint('#3b4654', 0.4, 0.3), 0.03)
    r = pixels(f - 0.046)
    r(-1.36, zh - 0.13, 1.15, 0.26, '#0b3d46', 0)
    for i in range(9):
        r(-1.31 + i * 0.085, zh - 0.1, 0.055, (0.08, 0.12, 0.1, 0.16, 0.13, 0.19, 0.15, 0.2, 0.18)[i], '#2ff0e0', 1)
    r(-0.5, zh + 0.03, 0.24, 0.05, '#d6fffb', 1)
    r(-0.5, zh - 0.07, 0.16, 0.05, '#7fd8d2', 1)
    for i in range(4):
        led(0.06 + i * 0.15, zh, f - 0.045, '#3df58b' if i != 2 else '#4aa8ff', 0.04)
    cyl(0.13, 0.04, (1.24, f - 0.055, zh), metal('#d5dbe2', 0.22, False), axis='y', bevel=0.012)
    torus(0.085, 0.017, (1.24, f - 0.077, zh), glow('#2ff0e0', 2), axis='y', seg=40, ring=10)
    # right flank: vents and a recessed grip
    for j in range(4):
        for i in range(9):
            box((0.014, 0.1, 0.34), (W / 2 + 0.002, -0.75 + i * 0.2, z0 + 0.5 + j * 0.46), dark, 0.004, 1)
    box((0.03, 1.1, 0.24), (W / 2, 0.05, z0 + H - 0.55), dark, 0.012)
    box((0.06, 1.16, 0.06), (W / 2, 0.05, z0 + H - 0.42), metal('#c9d1da', 0.3), 0.02)
    box((W - 0.5, D - 0.5, 0.03), (0, 0.05, z0 + H + 0.005), paint('#6c7b8d', 0.4, 0.35), 0.012)
    top_vents(-W / 2 + 0.5, W / 2 - 0.5, 0.2, D / 2 - 0.4, z0 + H + 0.022, 12, 4)


def vm():
    """A machine inside a machine: mini-server sealed in an acrylic case on a lit base."""
    S, zb = 2.9, 0.42
    green = '#2fe07f'
    slate = paint('#4a5768', 0.38, 0.4)
    prism(rrect(S + 0.3, S + 0.3, 0.38), 0.2, (0, 0, 0), slate, 0.04)
    prism(rrect(S + 0.16, S + 0.16, 0.34), 0.09, (0, 0, 0.19), glow(green, 1.6), 0)
    prism(rrect(S + 0.3, S + 0.3, 0.38), 0.16, (0, 0, 0.27), slate, 0.04)
    H = 2.6
    # inner machine
    alu, dark = metal('#c9d1da', 0.32), paint('#2c3642', 0.45, 0.2)
    iw, idp, n, uh = 1.9, 1.8, 4, 0.5
    y = -idp / 2
    box((iw + 0.1, idp + 0.1, 0.08), (0, 0, zb + 0.04), alu, 0.02)
    for k in range(n):
        z = zb + 0.12 + uh * (k + 0.5)
        box((iw, idp, uh * 0.88), (0, 0, z), alu, 0.03)
        box((iw - 0.08, 0.05, uh * 0.74), (0, y - 0.01, z), dark, 0.02)
        box((0.95, 0.03, 0.13), (-0.33, y - 0.035, z), glow(green, 2.2), 0.012)
        for i in range(3):
            led(0.4 + i * 0.18, z, y - 0.035, '#c9ffe0' if i == (k % 3) else green, 0.055)
        for i in range(5):
            box((0.012, 0.16, uh * 0.42), (iw / 2 + 0.002, -0.55 + i * 0.27, z), glow('#1fa862', 1.0) if k % 2 else cavity(), 0.003, 1)
    zt = zb + 0.12 + uh * n
    box((1.1, 1.1, 0.06), (0, 0, zt + 0.02), dark, 0.015)
    for i in range(6):
        box((0.07, 0.95, 0.15), (-0.4 + i * 0.16, 0, zt + 0.11), glow(green, 0.9), 0.01, 1)
    # acrylic shell: clear walls, brighter polished edges
    prism(rrect(S, S, 0.3), H, (0, 0, zb), glass('#d2ffe6', 0.06, 0.09), 0.05)
    edge = glass('#c8ffe2', 0.15, 0.62)
    for z in (zb + 0.03, zb + H - 0.02):
        pts = rrect(S, S, 0.3)
        o = tube([(px, py, z) for px, py in pts], 0.045, edge, smooth=False)
        o.data.splines[0].use_cyclic_u = True
    c = S / 2 - 0.3 + 0.3 * math.cos(math.pi / 4)
    for i in (-1, 1):
        for j in (-1, 1):
            tube([(i * c, j * c, zb + 0.03), (i * c, j * c, zb + H - 0.02)], 0.04, edge, smooth=False)
            cyl(0.12, 0.08, (i * (c - 0.14), j * (c - 0.14), zb + H + 0.035), metal('#d9dfe6', 0.22, False), bevel=0.02)


def _container(W, L, H, colour, light, ribs, detail=True):
    """ISO box standing on z=0, doors facing -Y."""
    main, frame, deep = paint(colour, 0.42, 0.15), paint(light, 0.4, 0.15), paint('#28323e', 0.6, 0.1)
    p, dep = H * 0.065, H * 0.032  # post size, rib depth
    cast = H * 0.1
    cs = metal('#8f9baa', 0.42, False) if detail else frame
    x1, y1 = W / 2, L / 2
    box((W - 2 * dep - 0.02, L - 2 * dep - 0.02, H - p - 0.04), (0, 0, H / 2), main, 0)
    for s in (-1, 1):
        corrugated(L - 2 * p, H - 2 * p, ribs, dep, main, (s * (x1 - dep - 0.004), 0, H / 2), (0, 0, s * math.pi / 2))
        for z in (p / 2 + 0.01, H - p / 2 - 0.01):  # side rails
            box((p, L - 2 * cast + 0.04, p), (s * (x1 - p / 2), 0, z), frame, 0.01, 2)
        for t in (-1, 1):
            box((p * 1.2, p * 1.2, H - 2 * cast + 0.04), (s * (x1 - p * 0.6), t * (y1 - p * 0.6), H / 2), frame, 0.012, 2)
            for z in (cast / 2, H - cast / 2):
                box((cast * 1.05, cast * 1.25, cast), (s * (x1 - cast * 0.5), t * (y1 - cast * 0.6), z), cs, 0.012, 2)
                box((cast * 0.42, 0.012, cast * 0.5), (s * (x1 - cast * 0.5), t * (y1 + cast * 0.025), z), cavity(), cast * 0.15)
                box((0.012, cast * 0.62, cast * 0.42), (s * (x1 + cast * 0.025), t * (y1 - cast * 0.6), z), cavity(), cast * 0.15)
    for z in (p / 2 + 0.01, H - p / 2 - 0.01):
        for t in (-1, 1):
            box((W - 2 * cast + 0.04, p, p), (0, t * (y1 - p / 2), z), frame, 0.01, 2)
    # roof ribs run across
    corrugated(L - 2 * p, W - 2 * p, ribs, dep, main, (0, 0, H - dep - 0.004), (-math.pi / 2, 0, math.pi / 2))
    corrugated(W - 2 * p, H - 2 * p, max(4, ribs // 2), dep, main, (0, y1 - dep - 0.004, H / 2), (0, 0, math.pi))
    # doors
    f = -y1 + dep
    dw, dh = W / 2 - p * 1.35, H - 2.2 * p
    for s in (-1, 1):
        cx = s * (dw / 2 + 0.008 * H)
        box((dw, 0.05 * H / 2, dh), (cx, f, H / 2), main, 0.012, 2)
        for k in range(3 if detail else 2):
            m = 3 if detail else 2
            box((dw * 0.9, 0.05 * H / 2, dh / m * 0.72), (cx, f - 0.012 * H, H / 2 + (k - (m - 1) / 2) * dh / m), main, 0.018, 2)
    box((0.012 * H, 0.03, dh), (0, f - 0.028 * H, H / 2), deep, 0)
    return f, dw, dh, main, frame, deep


def container():
    """Twenty-foot shipping container, doors to the front."""
    W, L, H = 2.45, 4.3, 2.55
    f, dw, dh, main, frame, deep = _container(W, L, H, '#1f6fd6', '#1a5db8', 13)
    steel, dkst = metal('#d3dae2', 0.3, False), metal('#8f9baa', 0.35, False)
    g = f - 0.085
    for s in (-1, 1):
        for i, dx in enumerate((0.27, 0.76)):  # locking bars
            x = s * (dx * dw + 0.02)
            cyl(0.038, dh + 0.12, (x, g - 0.045, H / 2), steel, bevel=0.006, verts=24)
            for z in (0.17, 0.4, 0.62, 0.83):
                box((0.15, 0.08, 0.075), (x, g - 0.022, H * z), dkst, 0.012, 2)
            for z in (0.135, H - 0.135):
                box((0.14, 0.12, 0.1), (x, g - 0.03, z), dkst, 0.015, 2)
            hz = H * (0.36 if i == 0 else 0.42)
            box((0.42, 0.035, 0.075), (x + s * 0.15 * (1 if i == 0 else -1), g - 0.1, hz), steel, 0.012, 2)
        for z in (0.2, 0.42, 0.64, 0.85):  # hinges
            box((0.1, 0.07, 0.13), (s * (W / 2 - 0.2), f - 0.06, H * z), dkst, 0.012, 2)
    white, yellow = plastic('#f2f6fb', 0.5, 0), plastic('#ffc531', 0.5, 0)
    q = f - 0.0835
    for k, w in enumerate((0.3, 0.22, 0.27)):  # stencilled plate, right door
        box((w, 0.012, 0.05), (0.54 - (0.3 - w) / 2, q + 0.012, H * 0.78 - k * 0.09), white, 0)
    box((0.3, 0.012, 0.22), (-0.54, q + 0.012, H * 0.75), yellow, 0.004, 1)
    for x in (-0.55, 0.55):  # fork pockets
        box((0.012, 0.42, 0.11), (W / 2 + 0.002, x, 0.083), cavity(), 0.004, 1)


def k8s():
    """Cluster: a hex tray of small container modules around a lit controller."""
    R = 2.3
    slate, light = paint('#5c6b80', 0.36, 0.45), plastic('#dbe2ea', 0.4)
    blue = glow('#22b4f5', 1.2)
    hexa = lambda r: [(r * math.cos(math.radians(60 * i)), r * math.sin(math.radians(60 * i))) for i in range(6)]
    prism(hexa(R), 0.24, (0, 0, 0), slate, 0.05, 4)
    prism(hexa(R - 0.08), 0.1, (0, 0, 0.23), blue, 0)
    prism(hexa(R), 0.18, (0, 0, 0.32), slate, 0.05, 4)
    prism(hexa(R - 0.2), 0.04, (0, 0, 0.48), light, 0.012)
    z = 0.52

    def module(x, y, z, c, l):
        def one():
            f, dw, dh, *_ = _container(0.98, 1.06, 0.9, c, l, 5, False)
            for s in (-1, 1):
                cyl(0.028, dh, (s * dw * 0.5, f - 0.055, 0.45), metal('#dbe1e8', 0.28, False), bevel=0.003, verts=16)

        group(one, (x, y, z))

    cols = {'blue': ('#2f7bf6', '#2566d2'), 'orange': ('#f0803c', '#d56a29'), 'teal': ('#14b8a6', '#0f9b8c'), 'violet': ('#8b5cf6', '#7446df'), 'amber': ('#ecb22e', '#cf9717'), 'red': ('#e5534b', '#c9403a')}
    # degrees round the tray → stack, bottom first; the back row is two high
    for a, stack in ((-60, ['blue']), (-120, ['red']), (0, ['orange']), (180, ['amber', 'teal']), (120, ['blue', 'violet']), (60, ['red', 'teal'])):
        x, y = 1.36 * math.cos(math.radians(a)), 1.36 * math.sin(math.radians(a))
        for k, c in enumerate(stack):
            module(x, y, z + k * 0.902, *cols[c])
    # controller mast in the middle
    cyl(0.5, 0.2, (0, 0, z + 0.1), slate, bevel=0.04, verts=6)
    cyl(0.4, 1.9, (0, 0, z + 1.1), light, bevel=0.05, verts=6)
    for k in range(5):
        cyl(0.42, 0.11, (0, 0, z + 0.6 + k * 0.31), blue, bevel=0.01, verts=6)
    cyl(0.48, 0.14, (0, 0, z + 2.1), slate, bevel=0.03, verts=6)
    cyl(0.25, 0.06, (0, 0, z + 2.19), blue, bevel=0.015)


def managed_db():
    """Database drum: three machined tiers with lit seams, docked on a cloud-shaped plinth."""
    white = plastic('#cbdaee', 0.5, 0.1)
    # plinth: overlapping pillows, around a flat dock for the drum
    for x, y, r, h in ((-1.2, -0.8, 0.8, 0.6), (-0.1, -1.32, 0.86, 0.52), (1.08, -0.98, 0.88, 0.6), (1.5, 0.15, 0.72, 0.66), (-1.62, 0.2, 0.66, 0.58), (-0.95, 1.0, 0.85, 0.8), (0.75, 1.1, 0.9, 0.7)):
        cyl(r, h, (x, y, h / 2), white, bevel=h * 0.44, verts=96, seg=10)
    cyl(1.62, 0.64, (0, 0, 0.32), white, bevel=0.1, verts=96)
    z = 0.64
    violet, steel = metal('#7a6cf0', 0.3, False), metal('#d3dae3', 0.26, False)
    disc = plastic('#c3cdda', 0.3, 0.6)
    R, h = 1.42, 0.68
    cyl(R + 0.1, 0.1, (0, 0, z + 0.04), steel, bevel=0.03, verts=128)
    z += 0.08
    for k in range(3):
        cyl(R - 0.08, 0.14, (0, 0, z + 0.06), glow('#49d6ff', 1.9), bevel=0, verts=128)
        z += 0.12
        cyl(R, h, (0, 0, z + h / 2), violet, bevel=0.06, verts=128, seg=4)
        cyl(R + 0.012, 0.07, (0, 0, z + h - 0.13), steel, bevel=0.01, verts=128)
        # status window on the front, following the curve
        for i in range(5):
            a = math.radians(-90 + 28 + (i - 2) * 10)
            c = ('#3df58b', '#3df58b', '#3df58b', '#ffffff', '#ffc531')[(i + k) % 5] if i > 1 else '#3df58b'
            sphere(0.066, (R * math.cos(a), R * math.sin(a), z + 0.25), glow(c, 1.4), (1, 1, 1), 24)
        z += h
    # top platter: polished disc, glass, spindle
    cyl(R - 0.12, 0.05, (0, 0, z + 0.015), disc, bevel=0.015, verts=128)
    torus(R - 0.3, 0.03, (0, 0, z + 0.04), glow('#49d6ff', 1.7), seg=128)
    for r in (0.95, 0.75, 0.55):
        torus(r, 0.012, (0, 0, z + 0.04), metal('#8f9baa', 0.3, False), seg=96, ring=8)
    cyl(0.32, 0.1, (0, 0, z + 0.08), violet, bevel=0.03, verts=64)
    cyl(0.12, 0.05, (0, 0, z + 0.14), steel, bevel=0.015, verts=48)


MODELS = {
    'end-user': end_user,
    'printer': printer,
    'iot': iot,
    'camera': camera,
    'storage': storage,
    'vm': vm,
    'container': container,
    'k8s': k8s,
    'managed-db': managed_db,
}
