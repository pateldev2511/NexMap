"""Desk and home gear: laptop, IP phone, smartphone, modem, small NAS."""
from studio import *
from models_endpoints import arc, group, lit, prism, rrect

UP = (math.pi / 2, 0, 0)  # prism outline XY → world XZ, extruding toward the viewer
SIDE = (math.pi / 2, 0, math.pi / 2)  # prism outline XY → world YZ, extruding toward +X


# ── Local helpers ───────────────────────────────────────────────────────────


def lit_ramp(colors, strength=1.0):
    """lit(), but a smooth bottom-to-top gradient: wallpapers."""
    k = f'ramp{colors}{strength}'
    m = bpy.data.materials.get(k)
    if not m:
        m = bpy.data.materials.new(k)
        m.use_nodes = True
        nt = m.node_tree
        b = nt.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (0.004, 0.005, 0.007, 1)
        b.inputs['Roughness'].default_value = 0.25
        b.inputs['Specular IOR Level'].default_value = 0.22
        b.inputs['Emission Strength'].default_value = strength
        co, sep, mix = (nt.nodes.new(f'ShaderNode{n}') for n in ('TexCoord', 'SeparateXYZ', 'Math'))
        ramp = nt.nodes.new('ShaderNodeValToRGB')
        nt.links.new(co.outputs['Generated'], sep.inputs[0])
        mix.operation = 'MULTIPLY_ADD'  # lean the gradient a little: z + 0.35x, renormalised
        mix.inputs[1].default_value = 0.3
        nt.links.new(sep.outputs['X'], mix.inputs[0])
        z = nt.nodes.new('ShaderNodeMath')
        z.operation = 'MULTIPLY'
        z.inputs[1].default_value = 0.7
        nt.links.new(sep.outputs['Z'], z.inputs[0])
        nt.links.new(z.outputs[0], mix.inputs[2])
        nt.links.new(mix.outputs[0], ramp.inputs[0])
        el = ramp.color_ramp.elements
        while len(el) < len(colors):
            el.new(0.5)
        for i, c in enumerate(colors):
            el[i].position = i / (len(colors) - 1)
            el[i].color = hexc(c)
        nt.links.new(ramp.outputs[0], b.inputs['Emission Color'])
    return m


def canvas(y, step=0.004):
    """Returns tile(cx, cz, w, h, colour, layer, r, strength): a flat rounded UI element, by its centre."""

    def tile(cx, cz, w, h, color, layer=1, r=0.0, strength=1.0):
        mat = color if isinstance(color, bpy.types.Material) else lit(color, strength)
        o = rrect(w, h, min(r, min(w, h) * 0.499), 8) if r else [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
        return mesh_obj('tile', [(x, 0, z) for x, z in o], [tuple(range(len(o)))], mat, (cx, y - layer * step, cz))

    return tile


def disc(tile, cx, cz, r, color, layer, strength=1.0):
    return tile(cx, cz, 2 * r, 2 * r, color, layer, r, strength)


def coil(points, R, r, pitch, mat, straight=0.25):
    """A coiled cord along a smooth path; `straight` of plain cable at either end."""
    P = [Vector(p) for p in points]
    P = [2 * P[0] - P[1], *P, 2 * P[-1] - P[-2]]
    path = []
    for i in range(1, len(P) - 2):  # Catmull-Rom
        a, b, c, d = P[i - 1 : i + 3]
        for k in range(60):
            t = k / 60
            path.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3))
    path.append(P[-2])
    s = [0.0]
    for a, b in zip(path, path[1:]):
        s.append(s[-1] + (b - a).length)
    total, n = s[-1], int(s[-1] / pitch * 22)
    out, j, u = [], 0, None
    for i in range(n + 1):
        d = total * i / n
        while j < len(s) - 2 and s[j + 1] < d:
            j += 1
        p = path[j].lerp(path[j + 1], (d - s[j]) / max(s[j + 1] - s[j], 1e-6))
        t = (path[j + 1] - path[j]).normalized()
        u = ((u or Vector((0, 0, 1))) - t * (u or Vector((0, 0, 1))).dot(t)).normalized()  # carry the frame along
        w = t.cross(u)
        e = min(1, d / straight, (total - d) / straight)
        a = 2 * math.pi * d / pitch
        out.append(p + (u * math.cos(a) + w * math.sin(a)) * R * e * e * (3 - 2 * e))
    return tube([tuple(p) for p in out], r, mat, smooth=False)


# ── Models ──────────────────────────────────────────────────────────────────


def laptop():
    """Open aluminium notebook showing a small network map."""
    W, D, H = 3.7, 2.55, 2.42
    alu, edge = metal('#c9d0d9', 0.34), metal('#dfe5ec', 0.22, False)
    dark, key = plastic('#1c222b', 0.35), plastic('#36404e', 0.45, 0.05)
    z0, t = 0.05, 0.15
    y = -D / 2
    for i in (-1, 1):
        for j in (-1, 1):
            cyl(0.1, 0.06, (i * (W / 2 - 0.3), j * (D / 2 - 0.3), 0.03), plastic('#1b2027', 0.8, 0), bevel=0.012)
    prism(rrect(W, D, 0.2), t, (0, 0, z0), alu, 0.035, 4)
    top = z0 + t
    # keyboard: a shallow dark well full of keys
    kw, kd, ky = 3.2, 1.2, 0.36
    prism(rrect(kw + 0.08, kd + 0.08, 0.07), 0.006, (0, ky, top - 0.003), dark, 0)
    rows = [
        [1.0] * 14,
        [1.0] * 13 + [1.5],
        [1.5] + [1.0] * 13,
        [1.8] + [1.0] * 11 + [1.8],
        [2.3] + [1.0] * 10 + [2.3],
        [1.0, 1.0, 1.0, 1.3, 5.2, 1.3, 1.0, 1.0, 1.0],
    ]
    rh = [0.13] + [0.2] * 5
    gap, yy = 0.034, ky + kd / 2
    p = (kd - gap * 5) / sum(rh)
    for j, row in enumerate(rows):
        h = rh[j] * p
        u, x = (kw - gap * (len(row) - 1)) / sum(row), -kw / 2
        for i, w in enumerate(row):
            m = plastic('#2f7bf6', 0.4, 0.05) if (j, i) in ((3, 12),) else key
            box((w * u, h, 0.045), (x + w * u / 2, yy - h / 2, top + 0.018), m, 0.016, 2)
            x += w * u + gap
        yy -= h + gap
    # trackpad: a bright chamfer round a satin plate
    prism(rrect(1.36, 0.8, 0.08), 0.008, (0, -0.78, top - 0.003), metal('#8e99a7', 0.3, False), 0)
    prism(rrect(1.325, 0.765, 0.07), 0.008, (0, -0.78, top), metal('#d5dbe3', 0.42, False), 0)
    box((0.62, 0.06, 0.03), (0, y + 0.005, top - 0.012), metal('#8e99a7', 0.35, False), 0.012, 3)  # finger scoop
    for i in range(2):  # USB-C, then audio
        box((0.012, 0.2, 0.062), (W / 2 + 0.001, 0.72 - i * 0.32, z0 + 0.075), cavity(), 0.028, 4)
    cyl(0.034, 0.012, (W / 2 + 0.001, 0.14, z0 + 0.075), cavity(), axis='x', bevel=0, verts=24)
    # hinge barrel
    cyl(0.075, W - 0.9, (0, D / 2 - 0.05, top + 0.02), plastic('#39424f', 0.4), axis='x', bevel=0.01)

    def lid():
        zc = H / 2
        prism(rrect(W, H, 0.17), 0.09, (0, 0.045, zc), alu, 0.03, 4, rot=UP)
        prism(rrect(W - 0.03, H - 0.03, 0.155), 0.012, (0, -0.043, zc), edge, 0, rot=UP)
        prism(rrect(W - 0.07, H - 0.07, 0.14), 0.012, (0, -0.048, zc), dark, 0.004, 1, rot=UP)
        q = canvas(-0.06)
        sw, sh, sz = W - 0.22, H - 0.3, zc + 0.03
        x0, s0 = -sw / 2, sz - sh / 2
        q(0, sz, sw, sh, lit_ramp(('#3b2fc0', '#6a3df0', '#b04de8', '#ff7ab0')), 1, 0.05)
        disc(q, 0, H - 0.062, 0.018, '#4a5a78', 1)  # webcam
        # taskbar
        q(0, s0 + 0.09, sw - 0.02, 0.17, '#1c1650', 2)
        for i, c in enumerate(('#4aa8ff', '#12b886', '#ffb224', '#ff5d6c', '#a78bfa')):
            q(-0.52 + i * 0.26, s0 + 0.09, 0.15, 0.11, c, 3, 0.03)
        q(x0 + sw - 0.26, s0 + 0.09, 0.3, 0.04, '#d9d3ff', 3, 0.015)
        # one window: sidebar and a node map
        wx, wz, ww, wh = 0.0, s0 + 1.14, 2.98, 1.62
        q(wx, wz - 0.02, ww + 0.07, wh + 0.07, '#3a2796', 2, 0.1)
        q(wx, wz, ww, wh, '#f5f8fc', 3, 0.07)
        q(wx - ww / 2 + 0.31, wz, 0.62, wh, '#1f2c47', 4, 0.07)
        q(wx - ww / 2 + 0.5, wz, 0.24, wh, '#1f2c47', 4)
        l, tz = wx - ww / 2, wz + wh / 2
        disc(q, l + 0.16, tz - 0.15, 0.07, '#4aa8ff', 5)
        q(l + 0.4, tz - 0.15, 0.24, 0.045, '#c4d2ea', 5, 0.02)
        for i in range(5):
            q(l + 0.31, tz - 0.41 - i * 0.23, 0.46, 0.13, '#2f7bf6' if i == 1 else '#33456b', 5, 0.03)
            q(l + 0.29, tz - 0.41 - i * 0.23, 0.26, 0.036, '#ffffff' if i == 1 else '#90a3c7', 6, 0.015)
        q(l + 1.78, tz - 0.1, 2.32, 0.2, '#e2e9f3', 4)
        q(l + 1.15, tz - 0.1, 0.7, 0.05, '#8fa0b8', 5, 0.02)
        q(l + 2.68, tz - 0.1, 0.34, 0.11, '#2f7bf6', 5, 0.03)
        hub = (l + 1.72, wz - 0.1)
        nodes = [(l + 0.96, wz + 0.26, '#12b886'), (l + 0.96, wz - 0.47, '#ff9f1c'), (l + 2.5, wz + 0.26, '#7c5cf5'), (l + 2.5, wz - 0.47, '#ff5d6c')]
        for nx, nz, c in nodes:
            dx, dz = nx - hub[0], nz - hub[1]
            o = q((nx + hub[0]) / 2, (nz + hub[1]) / 2, math.hypot(dx, dz), 0.04, '#9fb1ca', 5)
            o.rotation_euler = (0, -math.atan2(dz, dx), 0)
        for nx, nz, c in nodes:
            q(nx, nz, 0.42, 0.3, c, 6, 0.07)
            q(nx, nz + 0.045, 0.24, 0.05, '#ffffff', 7, 0.02)
            q(nx - 0.04, nz - 0.055, 0.16, 0.04, '#ffffff', 7, 0.02)
        disc(q, *hub, 0.3, '#cfe1ff', 6)
        disc(q, *hub, 0.23, '#2f7bf6', 7)
        for i in range(3):
            q(hub[0], hub[1] + 0.075 - i * 0.075, 0.22, 0.045, '#ffffff', 8, 0.015)

    group(lid, (0, D / 2 - 0.05, top + 0.05), (math.radians(-17), 0, 0))


def ip_phone():
    """Desk phone: handset on its cradle, coiled cord, tilting colour LCD, keypad, line keys."""
    W, L, T, tilt = 3.9, 3.25, 0.3, math.radians(38)
    body, deck = plastic('#46546a', 0.42), plastic('#323d4e', 0.4)
    hand, soft = plastic('#39465a', 0.46, 0.1), plastic('#222a36', 0.6, 0)
    key, trim = plastic('#eef2f7', 0.4), metal('#c6ced8', 0.28, False)

    def handset():
        # side profile (y, z): two caps joined by an arched grip
        n, a = 24, 1.62
        outer = [(a - 2 * a * i / n, 0.52 + 0.26 * (1 - (1 - 2 * i / n) ** 2)) for i in range(n + 1)]
        inner = [(-a, 0.02), (-0.92, 0.02)] + [(-0.8 + 1.6 * i / 10, 0.2 + 0.24 * math.sin(math.pi * (i + 1) / 12) ** 0.6) for i in range(11)] + [(0.92, 0.02), (a, 0.02)]
        o = prism(list(reversed(inner + outer)), 0.86, (-0.43, 0, 0), hand, 0.15, 7, rot=SIDE, angle=35)
        for v in o.data.vertices:  # waist: narrower in the middle of the grip
            v.co.z = 0.43 + (v.co.z - 0.43) * (0.72 + 0.28 * min(1, abs(v.co.x) / 1.2) ** 2)
        return o

    def face():
        prism(rrect(W, L, 0.24), T, (0, 0, 0), body, 0.07, 5)
        top = T
        prism(rrect(W - 0.03, L - 0.03, 0.23), 0.03, (0, 0, 0.12), trim, 0)
        # cradle
        hx = -1.35
        prism(rrect(1.02, L - 0.12, 0.18), 0.05, (hx, 0, top - 0.02), deck, 0.02, 3)
        for s in (-1, 1):
            prism(rrect(0.8, 0.68, 0.16), 0.1, (hx, s * 1.24, top), soft, 0.03, 3)
        group(handset, (hx, 0.02, top + 0.09))
        # keypad: 3 x 4 with its glyphs
        kx, kz = -0.42, top + 0.02
        prism(rrect(1.5, 1.52, 0.1), 0.022, (kx + 0.43, -0.78, top - 0.006), deck, 0.006, 2)
        flat = (0, 0, 0)
        for j, row in enumerate(('123', '456', '789', '*0#')):
            for i, ch in enumerate(row):
                x, yy = kx + i * 0.45 - 0.02, -0.25 - j * 0.355
                box((0.38, 0.27, 0.09), (x, yy, kz + 0.02), key, 0.03, 3)
                text(ch, 0.23, (x, yy - (0.05 if ch == '*' else 0), kz + 0.067), plastic('#27303d', 0.5, 0), flat, 0.002)
        # navigation ring and call keys
        nx = 1.33
        cyl(0.36, 0.05, (nx, -0.42, top + 0.015), trim, bevel=0.015, verts=64)
        cyl(0.33, 0.07, (nx, -0.42, top + 0.025), plastic('#5d6c82', 0.35), bevel=0.02, verts=64)
        cyl(0.15, 0.09, (nx, -0.42, top + 0.035), key, bevel=0.02, verts=48)
        for a in range(4):
            cyl(0.028, 0.004, (nx + 0.24 * math.cos(a * math.pi / 2), -0.42 + 0.24 * math.sin(a * math.pi / 2), top + 0.062), key, bevel=0, verts=16)
        for i, c in enumerate(('#22c55e', '#ef4444')):
            box((0.35, 0.24, 0.08), (nx - 0.2 + i * 0.4, -0.99, kz + 0.02), glow(c, 0.5), 0.035, 3)
        for i in range(2):
            box((0.35, 0.2, 0.08), (nx - 0.2 + i * 0.4, -1.3, kz + 0.02), plastic('#8593a7', 0.4), 0.035, 3)

        def lcd():
            sw, sh = 2.5, 1.42
            prism(rrect(sw, sh, 0.13), 0.16, (0, sh / 2, 0), plastic('#232c39', 0.5, 0), 0.04, 4)
            prism(rrect(sw - 0.02, sh - 0.02, 0.12), 0.02, (0, sh / 2, 0.05), trim, 0)

            # drawn upright, then laid onto the module
            def screen():
                q = canvas(0, 0.003)
                cw, ch = 1.62, 1.0
                q(0, 0, cw + 0.06, ch + 0.06, '#0b1220', 0, 0.05)
                q(0, 0, cw, ch, lit_ramp(('#0f4fc4', '#1b78ee', '#2fb4f7')), 1, 0.03)
                q(0, ch / 2 - 0.09, cw, 0.18, '#0b3388', 2)
                q(-cw / 2 + 0.28, ch / 2 - 0.09, 0.4, 0.06, '#ffffff', 3, 0.02)
                for i in range(4):
                    q(cw / 2 - 0.3 + i * 0.06, ch / 2 - 0.12 + i * 0.011, 0.038, 0.04 + i * 0.022, '#7ff0b8', 3)
                # caller card
                q(0, 0.08, cw - 0.16, 0.42, '#ffffff', 2, 0.05)
                disc(q, -0.52, 0.08, 0.15, '#ffb224', 3)
                disc(q, -0.52, 0.12, 0.05, '#ffffff', 4)
                q(-0.52, 0.02, 0.15, 0.07, '#ffffff', 4, 0.034)
                q(0.05, 0.15, 0.66, 0.085, '#1f2c47', 3, 0.03)
                q(-0.05, 0.02, 0.46, 0.06, '#8ea3c4', 3, 0.03)
                disc(q, 0.58, 0.08, 0.09, '#22c55e', 3)
                for i, c in enumerate(('#dcecff', '#dcecff', '#dcecff', '#ff6b6b')):  # soft-key labels
                    q((i - 1.5) * 0.395, -0.36, 0.34, 0.15, c, 2, 0.03)
                    q((i - 1.5) * 0.395, -0.36, 0.2, 0.04, '#1c4fae' if i < 3 else '#ffffff', 3, 0.015)

            group(screen, (0, 0.79, 0.165), (-math.pi / 2, 0, 0))
            for i in range(4):
                box((0.33, 0.1, 0.05), ((i - 1.5) * 0.395, 0.125, 0.17), plastic('#a5b1c1', 0.4), 0.02, 2)
            for s in (-1, 1):  # line keys with status lamps
                for i in range(4):
                    yy = 1.18 - i * 0.255
                    box((0.25, 0.17, 0.05), (s * 1.05, yy, 0.17), plastic('#a5b1c1', 0.4), 0.025, 2)
                    c = ('#3df58b', '#ff5a5a', '#3df58b', '#ffb224')[(i + (s > 0)) % 4]
                    box((0.13, 0.06, 0.02), (s * 1.05, yy, 0.198), glow(c, 1.5), 0.008, 1)

        group(lcd, (0.55, 0.16, top - 0.02), (math.radians(15), 0, 0))

    z = L / 2 * math.sin(tilt) + 0.06
    group(face, (0, 0.2, z), (tilt, 0, 0))
    # foot: a hollow wedge carrying the slab
    c, s = math.cos(tilt), math.sin(tilt)
    at = lambda u, v: (0.2 + u * c - v * s, z + u * s + v * c)
    prism([at(-1.2, 0.03), (at(-1.2, 0)[0] + 0.12, 0), (1.62, 0), (1.62, 0.16), at(1.05, 0.03)], W - 0.7, (-(W - 0.7) / 2, 0, 0), plastic('#333f50', 0.5, 0), 0.05, 3, rot=SIDE)
    for i in range(5):
        box((0.012, 0.5 - i * 0.07, 0.07), ((W - 0.7) / 2 + 0.002, 0.72, 0.3 + i * 0.17), cavity(), 0.01, 1)
    # cord: off the mouthpiece, across the desk, back under the body
    e = at(-L / 2 - 0.02, T + 0.36)
    coil([(-1.35, e[0] + 0.05, e[1]), (-1.36, e[0] - 0.28, e[1] - 0.22), (-1.1, e[0] - 0.62, 0.15), (-0.35, e[0] - 0.8, 0.14), (0.35, e[0] - 0.55, 0.14), (0.45, e[0] - 0.02, 0.14), (0.3, e[0] + 0.7, 0.13)], 0.1, 0.034, 0.105, plastic('#39465a', 0.4, 0.2))


def mobile():
    """Smartphone leaning on a machined charging stand, home screen lit."""
    W, H, T = 2.15, 4.4, 0.24
    frame, back = metal('#a9b9cf', 0.24, False), plastic('#53698a', 0.25, 0.6)
    alu = metal('#c9d0d9', 0.32)
    lean = math.radians(-20)

    def phone():
        R, zc = 0.36, H / 2
        prism(rrect(W, H, R), T, (0, T / 2, zc), frame, 0.075, 6, rot=UP)
        prism(rrect(W - 0.1, H - 0.1, R - 0.05), 0.03, (0, T / 2 + 0.018, zc), back, 0.01, 2, rot=UP)
        prism(rrect(W - 0.1, H - 0.1, R - 0.05), 0.02, (0, -T / 2 + 0.006, zc), plastic('#0c1017', 0.08, 0.6), 0.008, 2, rot=UP)
        for s in (-1, 1):  # antenna breaks
            for z in (0.62, H - 0.62):
                box((0.012, T * 0.36, 0.035), (s * (W / 2 - 0.004), 0, z), plastic('#7486a0', 0.4), 0)
        box((0.045, 0.1, 0.52), (W / 2 + 0.012, 0, H * 0.67), frame, 0.02, 3)
        for z in (0.63, 0.75):
            box((0.045, 0.1, 0.32), (-W / 2 - 0.012, 0, H * z), frame, 0.02, 3)
        # home screen
        q = canvas(-T / 2 - 0.0145, 0.003)
        sw, sh = W - 0.2, H - 0.2
        q(0, zc, sw, sh, lit_ramp(('#0a2a8c', '#1857d8', '#19a7e8', '#5fe0d2')), 1, R - 0.1)
        t = zc + sh / 2
        disc(q, 0, t - 0.17, 0.065, '#05070b', 2)
        disc(q, 0, t - 0.17, 0.028, '#1c2f63', 3)
        q(-sw / 2 + 0.36, t - 0.17, 0.3, 0.06, '#ffffff', 2, 0.02)
        q(sw / 2 - 0.36, t - 0.17, 0.26, 0.09, '#ffffff', 2, 0.03)
        # clock + weather widget
        q(0, t - 0.76, 1.64, 0.74, '#ffffff', 2, 0.16)
        text('10:24', 0.44, (-0.3, -T / 2 - 0.026, t - 0.66), lit('#16264a'), depth=0.001)
        q(-0.42, t - 0.98, 0.66, 0.07, '#8ea3c4', 3, 0.03)
        disc(q, 0.55, t - 0.68, 0.17, '#ffb224', 3)
        q(0.52, t - 0.86, 0.42, 0.15, '#b9d3f5', 4, 0.075)
        disc(q, 0.5, t - 0.8, 0.12, '#b9d3f5', 4)
        # apps
        cols = ('#22c55e', '#ff9f1c', '#ffffff', '#ff5d6c', '#7c5cf5', '#ffd43b', '#12b886', '#ff7ab0', '#ffffff', '#ff6b3d', '#22b8cf', '#a855f7')
        S, px, pz = 0.355, 0.44, 0.5
        glyph = lambda c: '#2f7bf6' if c == '#ffffff' else '#ffffff'

        def app(x, z, c, k):
            q(x, z, S, S, c, 3, 0.09)
            g = glyph(c)
            if k == 0:  # tiles
                for i in range(4):
                    q(x - 0.055 + (i % 2) * 0.11, z - 0.055 + (i // 2) * 0.11, 0.085, 0.085, g, 4, 0.025)
            elif k == 1:  # bars
                for i, h in enumerate((0.09, 0.15, 0.2)):
                    q(x - 0.075 + i * 0.075, z - 0.1 + h / 2, 0.05, h, g, 4)
            elif k == 2:  # ring
                disc(q, x, z, 0.11, g, 4)
                disc(q, x, z, 0.06, c, 5)
            elif k == 3:  # lines
                for i, w in enumerate((0.2, 0.2, 0.12)):
                    q(x - (0.2 - w) / 2, z + 0.07 - i * 0.07, w, 0.038, g, 4, 0.015)
            else:  # envelope-ish card
                q(x, z, 0.22, 0.16, g, 4, 0.03)
                o = q(x, z + 0.035, 0.1, 0.1, c, 5)
                o.rotation_euler = (0, math.pi / 4, 0)

        for i, c in enumerate(cols):
            app((i % 4 - 1.5) * px, t - 1.5 - (i // 4) * pz, c, (i * 2 + i // 4) % 5)
        for i in range(3):
            disc(q, (i - 1) * 0.09, t - 2.98, 0.022, '#ffffff' if i == 0 else '#6fb3f2', 3)
        q(0, zc - sh / 2 + 0.42, sw - 0.14, 0.54, '#5f8df0', 2, 0.2)
        for i, c in enumerate(('#22c55e', '#ffffff', '#ff9f1c', '#ff5d6c')):
            app((i - 1.5) * px, zc - sh / 2 + 0.42, c, (0, 4, 2, 3)[i])
        q(0, zc - sh / 2 + 0.075, 0.62, 0.035, '#ffffff', 2, 0.017)

    y0, z0 = -0.62, 0.36
    group(phone, (0, y0, z0), (lean, 0, 0))
    # stand: weighted foot, angled spine, lip
    prism(rrect(2.0, 2.1, 0.5, 16), 0.15, (0, 0.18, 0), alu, 0.04, 4)
    prism(rrect(1.7, 1.8, 0.42, 16), 0.02, (0, 0.18, 0.14), plastic('#8e9bad', 0.5, 0), 0.006, 1)

    def spine():
        box((0.95, 0.12, 2.3), (0, T / 2 + 0.1, 1.0), alu, 0.045, 4)
        box((1.2, 0.05, 1.3), (0, T / 2 + 0.035, 1.6), plastic('#3a4452', 0.6, 0), 0.02, 3)
        box((1.2, 0.56, 0.1), (0, -0.02, -0.055), alu, 0.04, 4)
        box((1.2, 0.09, 0.22), (0, -T / 2 - 0.085, 0.03), alu, 0.035, 4)

    group(spine, (0, y0, z0), (lean, 0, 0))
    box((0.95, 0.5, 0.2), (0, y0 + 0.16, 0.2), alu, 0.05, 3)


def modem():
    """Upright broadband modem: status lamps on a dark band, coax and Ethernet on its flank."""
    W, H, D = 2.35, 3.5, 1.3
    white, grey, slate = plastic('#e3e8ee', 0.38, 0.25), plastic('#9aa8b9', 0.45), plastic('#3a4658', 0.42)
    y, zb = -D / 2, 0.2
    prism(rrect(W - 0.1, D + 0.5, 0.3, 14), 0.12, (0, 0, 0), slate, 0.04, 4)  # foot
    prism(rrect(W - 0.5, D - 0.2, 0.2), 0.12, (0, 0, 0.1), slate, 0)
    prism(rrect(W, D, 0.26, 14), H, (0, 0, zb), white, 0.09, 6)
    top = zb + H
    # front: glossy band with the lamps, ribs under it
    fw = W - 0.52
    prism(rrect(fw, H - 0.42, 0.16), 0.04, (0, y + 0.01, zb + H / 2), plastic('#1e2736', 0.3, 0.1), 0.015, 3, rot=UP)
    f = y - 0.032
    q = canvas(f, 0.003)
    for i, c in enumerate(('#3df58b', '#3df58b', '#3df58b', '#4aa8ff', '#ffb224')):
        z = top - 0.62 - i * 0.44
        prism(rrect(0.5, 0.2, 0.1), 0.025, (0.4, f + 0.005, z), glow(c, 1.5), 0.008, 2, rot=UP)
        ink, x = '#dbe6f5', -0.42
        if i == 0:  # power
            arc(0.075, 0.105, 125, 415, (x, f - 0.004, z), lit(ink))
            q(x, z + 0.075, 0.03, 0.1, ink, 1)
        elif i == 1:  # downstream / upstream
            for s in (-1, 1):
                q(x + s * 0.065, z - s * 0.03, 0.032, 0.14, ink, 1)
                mesh_obj('head', [(-0.058, 0, 0), (0.058, 0, 0), (0, 0, s * 0.085)], [(0, 1, 2)], lit(ink), (x + s * 0.065, f - 0.004, z + s * 0.025))
        elif i == 2:  # online: globe
            arc(0.08, 0.105, 0, 360, (x, f - 0.004, z), lit(ink))
            q(x, z, 0.19, 0.022, ink, 1)
            q(x, z, 0.022, 0.19, ink, 1)
        elif i == 3:  # link
            q(x, z + 0.055, 0.1, 0.08, ink, 1)
            q(x, z, 0.022, 0.06, ink, 1)
            q(x, z - 0.03, 0.22, 0.022, ink, 1)
            for s in (-1, 1):
                q(x + s * 0.09, z - 0.07, 0.07, 0.06, ink, 1)
        else:  # phone line
            for k in range(3):
                q(x - 0.06 + k * 0.06, z - 0.05 + k * 0.02, 0.036, 0.08 + k * 0.045, ink, 1)
    for i in range(3):
        box((fw - 0.5, 0.02, 0.035), (0, f, zb + 0.46 + i * 0.11), plastic('#41506a', 0.4), 0.008, 1)
    # top grille
    for i in range(9):
        box((0.1, D - 0.55, 0.012), ((i - 4) * 0.2, 0, top), cavity(), 0.005, 1)

    def flank():  # drawn facing the front, then turned to face +X
        g = -W / 2
        prism(rrect(0.8, H - 0.5, 0.12), 0.03, (0, g + 0.012, zb + H / 2), slate, 0.01, 2, rot=UP)
        p = g - 0.018
        for i in range(3):
            rj45(0, top - 0.6 - i * 0.52, p, 0.46, 0.42, '#3df58b' if i != 1 else '#ffb224', plastic('#f2c230', 0.35) if i == 0 else None)
        cyl(0.04, 0.02, (0, p - 0.002, zb + 1.32), cavity(), axis='y', bevel=0, verts=20)  # reset
        gold = metal('#dcb04a', 0.26, False)
        cz = zb + 0.78
        cyl(0.25, 0.05, (0, p - 0.02, cz), metal('#c6ced8', 0.3, False), axis='y', bevel=0.01, verts=6)
        cyl(0.17, 0.24, (0, p - 0.12, cz), gold, axis='y', bevel=0.01)
        for k in range(4):
            torus(0.17, 0.014, (0, p - 0.08 - k * 0.045, cz), gold, axis='y', seg=40, ring=8)
        cyl(0.235, 0.2, (0, p - 0.27, cz), metal('#d3dae2', 0.22, False), axis='y', bevel=0.02, verts=6)
        cyl(0.15, 0.22, (0, p - 0.44, cz), metal('#aeb8c5', 0.28, False), axis='y', bevel=0.02, r2=0.17)

    group(flank, (0, 0, 0), (0, 0, math.pi / 2))
    x, cz = W / 2 + 0.55, zb + 0.78
    cord = plastic('#46546a', 0.45, 0.1)
    tube([(x - 0.06, 0, cz), (x + 0.16, 0, cz - 0.03), (x + 0.36, -0.02, cz - 0.4), (x + 0.42, 0.22, 0.13), (x + 0.42, 0.85, 0.1), (x + 0.05, 1.5, 0.1), (x - 0.8, 1.75, 0.1), (x - 1.7, 1.6, 0.1)], 0.1, cord)


def nas():
    """Four-bay desktop NAS: pale shell, upright lever-latch trays, status row, power button."""
    W, H, D, z0 = 3.0, 2.72, 2.25, 0.13
    y = -D / 2
    shell, slate = plastic('#dfe5ec', 0.4, 0.2), paint('#2a3340', 0.45, 0.2)
    tray, lever = paint('#4b596c', 0.4, 0.35), metal('#ccd4dd', 0.28, False)
    rubber_feet(W / 2 - 0.35, D / 2 - 0.35, 0.18, 0.16)
    prism(rrect(W, H, 0.2, 12), D, (0, D / 2, z0 + H / 2), shell, 0.05, 4, rot=UP)
    prism(rrect(W - 0.16, H - 0.16, 0.14, 12), 0.06, (0, y + 0.03, z0 + H / 2), slate, 0.02, 2, rot=UP)
    f = y - 0.03
    n, bw = 4, 0.665
    zlo, zhi = z0 + 0.62, z0 + H - 0.16
    bh, zc = zhi - zlo, (zlo + zhi) / 2
    dark = cavity()
    for i in range(n):
        x = (i - (n - 1) / 2) * bw
        box((bw * 0.97, 0.02, bh + 0.02), (x, f + 0.001, zc), dark, 0.01, 1)
        box((bw * 0.88, 0.12, bh * 0.965), (x, f - 0.035, zc), tray, 0.035, 3)
        g = f - 0.095
        # lever: a recessed grip up top, a satin bar running down, hinge at the foot
        box((bw * 0.62, 0.05, 1.0), (x, g - 0.012, zhi - 0.86), lever, 0.03, 3)
        box((bw * 0.38, 0.012, 0.22), (x, g - 0.04, zhi - 0.56), dark, 0.03, 2)
        box((bw * 0.4, 0.05, 0.1), (x, g - 0.05, zhi - 0.45), plastic('#2f8cff', 0.35, 0.3), 0.02, 3)
        for k in range(4):
            box((bw * 0.4, 0.01, 0.045), (x, g - 0.038, zhi - 0.88 - k * 0.105), plastic('#6b7a8f', 0.5, 0), 0.006, 1)
        for a in range(3):  # intake holes
            for b in range(3):
                cyl(0.045, 0.01, (x + (a - 1) * 0.15, g - 0.001, zlo + 0.14 + b * 0.12), dark, axis='y', bevel=0, verts=6)
        for s, c in ((-1, '#3df58b'), (1, '#3df58b' if i != 2 else '#ffb224')):
            box((0.15, 0.02, 0.075), (x + s * 0.105, g - 0.003, zhi - 0.17), glow(c, 1.4), 0.016, 2)
    # base strip: status lamps, USB, power
    zs = z0 + 0.36
    for i, c in enumerate(('#3df58b', '#4aa8ff', '#3df58b')):
        led(-1.17 + i * 0.2, zs, f, c, 0.052, 1.7)
    box((0.42, 0.04, 0.18), (0.1, f - 0.01, zs), metal('#cfd6de', 0.25, False), 0.012, 1)
    box((0.35, 0.012, 0.11), (0.1, f - 0.028, zs), dark, 0)
    box((0.33, 0.014, 0.045), (0.1, f - 0.032, zs + 0.02), plastic('#2f7bf6', 0.4), 0)
    cyl(0.17, 0.05, (1.1, f - 0.02, zs), metal('#d5dbe2', 0.22, False), axis='y', bevel=0.015)
    torus(0.115, 0.02, (1.1, f - 0.048, zs), glow('#4aa8ff', 2), axis='y', seg=48, ring=10)
    # right flank: louvres and a seam behind the bezel
    for i in range(9):
        box((0.014, 1.2, 0.075), (W / 2 + 0.001, 0.2, z0 + 0.62 + i * 0.185), dark, 0.03, 2)
    box((0.006, 0.02, H - 0.4), (W / 2 + 0.001, y + 0.22, z0 + H / 2), plastic('#8593a7', 0.5, 0), 0)
    box((W - 0.4, 0.02, 0.006), (0, y + 0.22, z0 + H + 0.001), plastic('#8593a7', 0.5, 0), 0)
    prism(rrect(W - 0.6, D - 0.72, 0.16), 0.03, (0, 0.14, z0 + H - 0.008), plastic('#c3ccd8', 0.45, 0.1), 0.012, 2)
    top_vents(-1.05, 1.05, 0.14, 0.78, z0 + H + 0.024, 12, 4)


MODELS = {'laptop': laptop, 'ip-phone': ip_phone, 'mobile': mobile, 'modem': modem, 'nas': nas}
