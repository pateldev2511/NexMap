"""Network infrastructure: routing, security, wireless, cabling, power and racks."""
from studio import *

# ── Local parts ─────────────────────────────────────────────────────────────


def prism(pts, depth, loc, mat, bevel=0.02, seg=3):
    """A 2D outline (x, z — counter-clockwise seen from the front) extruded along Y."""
    n = len(pts)
    vs = [(x, -depth / 2, z) for x, z in pts] + [(x, depth / 2, z) for x, z in pts]
    fs = [tuple(range(n)), tuple(reversed(range(n, 2 * n)))]
    fs += [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)]
    o = mesh_obj('prism', vs, fs, mat, loc)
    if bevel:
        b = o.modifiers.new('bevel', 'BEVEL')
        b.width = min(bevel, depth * 0.45)
        b.segments = seg
        b.limit_method = 'ANGLE'
        b.angle_limit = math.radians(50)
        o.modifiers.new('wn', 'WEIGHTED_NORMAL')
    o.data.shade_smooth()
    return o


def round_rect(w, h, r, n=10):
    """Rounded-rectangle outline for `prism`."""
    out = []
    for cx, cz, a0 in ((w / 2 - r, -h / 2 + r, -90), (w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            out.append((cx + r * math.cos(a), cz + r * math.sin(a)))
    return out


def shield(w, h):
    """Heater-shield outline, centred on its middle."""
    side = [(0.5, 0.36), (0.5, 0.02), (0.46, -0.14), (0.37, -0.28), (0.23, -0.4), (0, -0.52)]
    top = [(0.26, 0.4), (0.12, 0.45), (0, 0.5)]
    right = list(reversed(side)) + top[:-1]
    pts = right + [(0, 0.5)] + [(-x, z) for x, z in reversed(right) if x > 0]
    return [(x * w, z * h) for x, z in pts]


def lathe(profile, mat, seg=128):
    """Revolve (radius, height) pairs — bottom to top — about Z; r=0 ends close to a point."""
    vs, fs, n = [], [], len(profile)
    for i in range(seg):
        a = 2 * math.pi * i / seg
        vs += [(r * math.cos(a), r * math.sin(a), z) for r, z in profile]
    for i in range(seg):
        j = (i + 1) % seg
        for k in range(n - 1):
            q = [i * n + k, j * n + k, j * n + k + 1, i * n + k + 1]
            if profile[k][0] < 1e-6:
                q.pop(1)
            elif profile[k + 1][0] < 1e-6:
                q.pop(2)
            fs.append(tuple(q))
    return mesh_obj('lathe', vs, fs, mat, smooth=True)


def pose(objs, loc, rot):
    """Place a group modelled around the origin."""
    e = bpy.data.objects.new('pose', None)
    bpy.context.scene.collection.objects.link(e)
    e.location, e.rotation_euler = loc, rot
    for o in objs:
        o.parent = e
    return e


def arc(r, a0, a1, loc, thick, mat, n=14):
    """A round-section arc on a front panel (degrees, 0 = +X, 90 = up)."""
    x, y, z = loc
    return tube([(x + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), y, z + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)], thick, mat)


def label(s, size, loc, mat, depth=0.001):
    """`text`, baked to a mesh."""
    t = text(s, size, loc, mat, depth=depth)
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(t.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    o = _link_mesh(me, loc, tuple(t.rotation_euler))
    bpy.data.objects.remove(t)
    return o


def _link_mesh(me, loc, rot):
    o = bpy.data.objects.new('label', me)
    o.location, o.rotation_euler = loc, rot
    bpy.context.scene.collection.objects.link(o)
    return o


def thumbscrew(x, z, y, r=0.05):
    cyl(r, 0.07, (x, y - 0.03, z), metal('#dfe4ea', 0.25, False), axis='y', bevel=0.01, verts=24)
    box((r * 1.3, 0.008, r * 0.3), (x, y - 0.066, z), cavity(), 0)


def card(x, z, w, h, y):
    """A modular interface card: face plate, thumbscrews. Returns the plate's surface."""
    box((w + 0.03, 0.02, h + 0.03), (x, y, z), cavity(), 0.004, 1)
    box((w, 0.06, h), (x, y - 0.025, z), metal('#c4ccd6', 0.33), 0.014)
    for s in (-1, 1):
        thumbscrew(x + s * (w / 2 - 0.085), z, y - 0.052)
    return y - 0.055


# ── Models ──────────────────────────────────────────────────────────────────


def router():
    """Modular branch router: fan intake, two rows of interface cards, big fixed ports."""
    W, H, D = 3.9, 1.72, 2.2
    y, b = -D / 2, 0.05
    box((W, D, H), (0, 0, H / 2 + b), paint('#40638c', 0.4, 0.35), 0.035)
    box((W - 0.06, 0.06, H - 0.06), (0, y - 0.015, H / 2 + b), paint('#2b3a4d', 0.48, 0.25), 0.018)
    f = y - 0.045
    rubber_feet(W / 2 - 0.35, D / 2 - 0.3, 0.14, 0.07)
    # intake: one big guarded fan
    fan(-1.12, 0.98, f, 0.62, blades=7)
    for i, c in enumerate(('#3df58b', '#3df58b', '#ffb224', '#4aa8ff')):
        led(-1.6 + i * 0.32, 0.18, f, c, 0.045)
    # cards
    for z in (1.42, 0.95):
        c = card(0.72, z, 2.2, 0.43, f)
        if z > 1.2:
            for i in range(4):
                rj45(0.06 + i * 0.35, z, c, 0.31, 0.31, '#3df58b' if i != 2 else '#ffb224')
            led(1.42, z, c, '#3df58b', 0.04)
        else:
            for i in range(3):
                sfp(0.12 + i * 0.42, z, c, 0.36, 0.25, module=i != 1)
            led(1.42, z, c, '#4aa8ff', 0.04)
    # fixed ports, console (pale-blue bezel), USB
    for i in range(3):
        rj45(-0.18 + i * 0.36, 0.42, f, 0.32, 0.32)
    rj45(1.05, 0.42, f, 0.32, 0.32, None, plastic('#55c8f2', 0.3))
    for i in (0, 1):
        box((0.26, 0.05, 0.1), (1.5, f - 0.012, 0.34 + i * 0.16), metal('#cfd6de', 0.25, False), 0.006, 1)
        box((0.2, 0.012, 0.05), (1.5, f - 0.036, 0.34 + i * 0.16), cavity(), 0)
    top = H + b
    top_vents(-W / 2 + 0.35, W / 2 - 0.35, 0.1, D / 2 - 0.25, top + 0.001, 14, 4)
    box((W - 0.08, 0.025, 0.004), (0, y + 0.42, top + 0.001), cavity(), 0)
    # side louvres
    for i in range(7):
        box((0.01, 0.07, 0.85), (W / 2 + 0.001, -0.55 + i * 0.2, H / 2 + b), cavity(), 0.003, 1)


def firewall():
    """Security appliance: red bezel with a shield in relief, a handful of ports."""
    W, H, D = 4.3, 1.2, 2.2
    y, b = -D / 2, 0.05
    red = plastic('#b51d28', 0.32, 0.3)
    box((W, D, H), (0, 0, H / 2 + b), paint('#7d8794', 0.4, 0.4), 0.03)
    box((W + 0.05, 0.2, H + 0.05), (0, y - 0.05, H / 2 + b + 0.005), paint('#333b46', 0.45, 0.2), 0.04)
    f = y - 0.15
    rubber_feet(W / 2 - 0.35, D / 2 - 0.3, 0.13, 0.07)
    # red bezel block, wrapping over the top and left edge
    prism([(-0.76, -0.63), (0.42, -0.63), (0.76, 0.63), (-0.76, 0.63)], 0.34, (-W / 2 + 0.72, y - 0.09, H / 2 + b + 0.02), red, 0.045, 4)
    r = y - 0.26
    sx, sz = -W / 2 + 0.6, H / 2 + b + 0.02
    prism(shield(0.86, 0.96), 0.07, (sx, r - 0.02, sz), metal('#eef1f5', 0.24, False), 0.022)
    prism(shield(0.64, 0.72), 0.03, (sx, r - 0.056, sz), red, 0.01)
    tube([(sx - 0.15, r - 0.075, sz + 0.0), (sx - 0.04, r - 0.075, sz - 0.12), (sx + 0.17, r - 0.075, sz + 0.14)], 0.035, metal('#ffffff', 0.3, False), smooth=False)
    # ports
    box((2.36, 0.02, 0.84), (0.8, f - 0.004, 0.68), paint('#5c6776', 0.4, 0.35), 0.02)
    p = f - 0.014
    for i in range(4):
        for k in (0, 1):
            rj45(-0.14 + i * 0.37, 0.49 + k * 0.38, p, 0.33, 0.32, '#3df58b' if (i + k) % 4 != 3 else '#ffb224')
    for k in (0, 1):
        sfp(1.6, 0.5 + k * 0.38, p, 0.42, 0.28, module=k == 0)
    box((2.36, 0.02, 0.05), (0.8, f - 0.004, 1.17), glow('#ff3b45', 1.6), 0.008)
    for i, c in enumerate(('#3df58b', '#3df58b', '#ff5a5a')):
        led(2.075, 0.42 + i * 0.24, f, c, 0.045)
    top = H + b
    top_vents(-W / 2 + 0.4, W / 2 - 0.4, 0.05, D / 2 - 0.25, top + 0.001, 16, 4)
    box((0.5, 0.75, 0.006), (W / 2 - 0.6, -0.5, top + 0.002), plastic('#e8edf3', 0.5, 0), 0.002, 1)
    for i in range(6):
        box((0.01, 0.07, 0.55), (W / 2 + 0.001, -0.3 + i * 0.2, H / 2 + b), cavity(), 0.003, 1)


def access_point():
    """Wi-Fi AP: shallow white dome, light ring, leaning on a little desk stand."""
    white, shade = plastic('#d3dae3', 0.3, 0.3), plastic('#8391a3', 0.4, 0.1)
    R = 1.25
    dome = [(0, -0.2), (R * 0.86, -0.2), (R * 0.95, -0.14), (R * 0.99, -0.05), (R, 0.03)]
    dome += [(R * math.cos(t) ** 0.55 if t < 1.57 else 0, 0.03 + 0.24 * math.sin(t)) for t in (math.radians(a) for a in range(6, 91, 6))]
    body = lathe(dome, white)
    z_at = lambda r: 0.03 + 0.24 * math.sin(math.acos((r / R) ** (1 / 0.55)))
    ring = torus(0.66, 0.06, (0, 0, z_at(0.66) - 0.022), glow('#0a8dff', 0.9), ring=12)
    groove = torus(0.66, 0.105, (0, 0, z_at(0.66) - 0.082), plastic('#93a1b2', 0.4), ring=12)
    seam = torus(R * 0.985, 0.035, (0, 0, -0.03), shade, seg=128, ring=8)
    dot = cyl(0.065, 0.02, (0, 0, z_at(0.05)), glow('#1fd873', 1.2), bevel=0.005, verts=32)
    plate = cyl(R * 0.72, 0.1, (0, 0, -0.24), shade, bevel=0.03, verts=96)
    lean = math.radians(68)
    cz = R * math.sin(lean) + 0.2
    pose([body, ring, groove, seam, dot, plate], (0, 0, cz), (lean, 0, math.radians(14)))
    # stand: weighted foot, two lips the disc sits on, a back strut
    st = []
    st.append(box((1.5, 1.25, 0.1), (0, 0.05, 0.07), plastic('#5d6b7c', 0.4, 0.1), 0.045, 5))
    st.append(cyl(0.02, 0.02, (0, 0.1, 0.01), shade, bevel=0))
    st.append(tube([(0, 0.55, 0.1), (0, 0.62, 0.5), (0, 0.4, 1.1)], 0.09, metal('#b9c2cd', 0.3, False)))
    for s in (-1, 1):
        st.append(tube([(s * 0.42, 0.1, 0.1), (s * 0.42, -0.42, 0.12), (s * 0.42, -0.62, 0.2), (s * 0.42, -0.66, 0.38)], 0.055, metal('#b9c2cd', 0.3, False)))
    pose(st, (0, 0, 0), (0, 0, math.radians(14)))


def wireless_controller():
    """WLAN controller: pale chassis, violet panel with radio waves, three antennas."""
    W, H, D = 3.9, 1.15, 2.0
    y, b = -D / 2, 0.05
    violet = plastic('#7443e0', 0.32, 0.3)
    box((W, D, H), (0, 0, H / 2 + b), paint('#b3bcc9', 0.38, 0.25), 0.05, 4)
    box((W - 0.06, 0.06, H - 0.06), (0, y - 0.015, H / 2 + b), paint('#465063', 0.45, 0.2), 0.03)
    f = y - 0.045
    rubber_feet(W / 2 - 0.35, D / 2 - 0.3, 0.13, 0.07)
    cz = H / 2 + b
    prism(round_rect(1.62, H - 0.08, 0.14), 0.14, (-W / 2 + 0.87, f - 0.03, cz), violet, 0.035, 4)
    e = (-W / 2 + 0.87, f - 0.115, cz - 0.32)
    white = plastic('#ffffff', 0.3, 0.2)
    sphere(0.105, e, white, (1, 0.45, 1))
    for r in (0.29, 0.49, 0.69):
        arc(r, 45, 135, e, 0.052, white)
    for i in range(4):
        rj45(0.08 + i * 0.41, 0.46, f, 0.36, 0.36, '#3df58b' if i != 3 else '#ffb224')
    # client-load light bar + status
    box((1.62, 0.03, 0.15), (0.7, f - 0.004, 0.92), cavity(), 0.01)
    for i in range(9):
        box((0.13, 0.02, 0.08), (-0.015 + i * 0.178, f - 0.022, 0.92), glow('#a978ff', 2.4) if i < 6 else plastic('#5a5570', 0.4), 0.006, 1)
    led(1.74, 0.46, f, '#3df58b', 0.05)
    led(1.74, 0.92, f, '#4aa8ff', 0.05)
    top = H + b
    top_vents(-W / 2 + 0.4, W / 2 - 0.4, -0.1, D / 2 - 0.35, top + 0.001, 15, 4, paint('#4a5464', 0.7, 0))
    # antennas on the rear edge
    dark = plastic('#39424f', 0.42, 0.1)
    for i in (-1, 0, 1):
        x, ay = i * 1.45, D / 2 + 0.12
        cyl(0.11, 0.24, (x, D / 2 + 0.08, 0.85), metal('#c9a14a', 0.3, False), axis='y')
        o1 = box((0.25, 0.13, 1.55), (0, 0, 1.0), dark, 0.06, 5)
        o2 = cyl(0.1, 0.4, (0, 0, 0.12), dark, bevel=0.03)
        o3 = box((0.262, 0.142, 0.09), (0, 0, 0.42), violet, 0.03, 4)
        pose([o1, o2, o3], (x, ay + 0.04, 0.85), (0, math.radians(i * 9), 0))


def load_balancer():
    """Application delivery controller: big traffic display, gold trim."""
    W, H, D = 4.2, 1.35, 2.2
    y, b = -D / 2, 0.05
    gold = metal('#d9982c', 0.32, False)
    box((W, D, H), (0, 0, H / 2 + b), paint('#606a77', 0.4, 0.4), 0.03)
    box((W, 0.09, H), (0, y - 0.03, H / 2 + b), paint('#39424e', 0.45, 0.25), 0.02)
    f = y - 0.075
    for z in (b + 0.055, H + b - 0.055):
        box((W + 0.03, 0.16, 0.13), (0, y - 0.05, z), gold, 0.025)
    rack_ears(W / 2, H + b, y)
    # display
    dw, dh, dx, dz = 2.35, 0.94, -0.78, H / 2 + b
    prism(round_rect(dw + 0.12, dh + 0.08, 0.07), 0.09, (dx, f - 0.02, dz), gold, 0.02)
    prism(round_rect(dw, dh - 0.03, 0.05), 0.02, (dx, f - 0.062, dz), plastic('#10203a', 0.18, 0.5), 0.004, 1)
    s = f - 0.074
    for k in range(3):
        box((dw - 0.25, 0.004, 0.012), (dx, s, dz - 0.12 + k * 0.22), glow('#3b5f8f', 0.6), 0)
    hs = (0.34, 0.52, 0.42, 0.68, 0.58, 0.74, 0.5, 0.62)
    for i, h in enumerate(hs):
        bx = dx - dw / 2 + 0.24 + i * 0.267
        box((0.17, 0.012, h), (bx, s - 0.006, dz - 0.38 + h / 2), glow('#ff9d0a', 0.75), 0.005, 1)
        box((0.17, 0.012, 0.035), (bx, s - 0.006, dz - 0.38 + h + 0.045), glow('#ffe08a', 1), 0)
    # ports
    for i in (0, 1):
        for k in (0, 1):
            sfp(0.82 + i * 0.44, 0.5 + k * 0.42, f, 0.38, 0.29, module=(i + k) % 2 == 0)
    for i, c in enumerate(('#3df58b', '#ffb224', '#4aa8ff')):
        led(1.58, 0.44 + i * 0.27, f, c, 0.05)
    cyl(0.13, 0.05, (1.91, f - 0.02, dz), metal('#d5dbe2', 0.25, False), axis='y')
    torus(0.085, 0.014, (1.91, f - 0.05, dz), glow('#ff9d0a', 1), axis='y', ring=8)
    top = H + b
    box((W - 0.06, D - 0.1, b), (0, 0, b / 2 + 0.004), paint('#2b323c', 0.6, 0.1), 0.01)
    top_vents(-W / 2 + 0.35, W / 2 - 0.35, 0.05, D / 2 - 0.22, top + 0.001, 16, 4)
    box((1.4, 0.55, 0.006), (-1.1, -0.55, top + 0.002), plastic('#e8edf3', 0.5, 0), 0.002, 1)


def patch_panel():
    """24-port panel: numbered label strips, and patch leads looping between jacks."""
    W, H = 4.4, 1.5
    y, z0 = 0.0, 0.42
    steel = paint('#b6bfcb', 0.36, 0.45)
    box((W, 0.08, H), (0, y + 0.04, z0 + H / 2), steel, 0.02)
    for s in (-1, 1):  # folded return edges + feet it stands on
        box((W, 0.55, 0.06), (0, 0.33, z0 + (H - 0.03 if s > 0 else 0.03)), steel, 0.015)
        box((0.09, 1.7, 0.09), (s * (W / 2 - 0.3), 0.15, 0.045), paint('#7c8795', 0.4, 0.4), 0.02)
        box((0.09, 0.09, z0 - 0.05), (s * (W / 2 - 0.3), 0.3, 0.065 + (z0 - 0.05) / 2 - 0.0), paint('#7c8795', 0.4, 0.4), 0.015)
        box((0.24, 0.04, H), (s * (W / 2 + 0.115), y + 0.03, z0 + H / 2), metal('#b4bcc7', 0.34), 0.012)
        for z in (0.2, 0.8):
            screw(s * (W / 2 + 0.12), z0 + H * z, y + 0.01, 0.055)
    box((W - 0.3, 0.7, 0.9), (0, 0.42, z0 + H / 2), paint('#56616f', 0.5, 0.2), 0.03)
    pw, rows = 0.335, (z0 + 0.4, z0 + 0.98)
    X = lambda i: -W / 2 + 0.29 + i * pw + (i // 6) * 0.13
    for r, z in enumerate(rows):
        for g in range(2):
            cx = (X(g * 6) + X(g * 6 + 5)) / 2
            box((pw * 6 + 0.04, 0.03, 0.4), (cx, y - 0.006, z), paint('#4a5563', 0.45, 0.2), 0.015)
            box((pw * 6 + 0.04, 0.03, 0.13), (cx, y - 0.006, z + 0.28), plastic('#ffffff', 0.45, 0), 0.008)
        for i in range(12):
            rj45(X(i), z, y - 0.02, 0.29, 0.3, None)
            label(str((1 - r) * 12 + i + 1), 0.13, (X(i), y - 0.022, z + 0.278), paint('#1f2937', 0.6, 0), depth=0.001)
    # patch leads: (from col, row, to col, row, colour, reach, lowest point)
    leads = ((0, 1, 3, 0, '#2f7bf6', 0.95, 0.42), (2, 1, 6, 1, '#ffb01f', 0.85, 0.95), (5, 0, 9, 0, '#ef4444', 0.8, 0.07),
             (7, 1, 11, 0, '#22b866', 1.0, 0.36), (1, 0, 4, 0, '#8b5cf6', 0.6, 0.14))
    for a, ra, c, rc, col, reach, low in leads:
        mat = plastic(col, 0.35, 0.2)
        for i, r in ((a, ra), (c, rc)):
            box((0.19, 0.2, 0.18), (X(i), y - 0.11, rows[r]), plastic('#e9eef5', 0.25, 0.3), 0.015)
            cyl(0.085, 0.2, (X(i), y - 0.29, rows[r]), mat, axis='y', r2=0.06, bevel=0.015)
        xa, xc, za, zc = X(a), X(c), rows[ra], rows[rc]
        tube([(xa, y - 0.3, za), (xa + 0.02, y - 0.52, za - 0.05), (xa * 0.82 + xc * 0.18, y - reach, (za + low) / 2),
              ((xa + xc) / 2, y - reach - 0.08, low), (xa * 0.18 + xc * 0.82, y - reach, (zc + low) / 2),
              (xc - 0.02, y - 0.52, zc - 0.05), (xc, y - 0.3, zc)], 0.058, mat)


def ups():
    """Tower UPS: lit LCD with charge gauge, buttons, louvred battery door."""
    W, H, D = 1.75, 3.1, 2.5
    y, b = -D / 2, 0.06
    box((W, D, H), (0, 0.04, H / 2 + b), paint('#566270', 0.42, 0.35), 0.05, 4)
    prism(round_rect(W + 0.06, H + 0.04, 0.12), 0.3, (0, y, H / 2 + b), plastic('#39434f', 0.38, 0.2), 0.05, 4)
    f = y - 0.15
    rubber_feet(W / 2 - 0.25, D / 2 - 0.3, 0.13, 0.08)
    # LCD
    lz = 2.4
    prism(round_rect(1.45, 1.02, 0.09), 0.07, (0, f - 0.01, lz), metal('#c9d1da', 0.28, False), 0.02)
    prism(round_rect(1.3, 0.87, 0.05), 0.02, (0, f - 0.05, lz), glow('#5fd0ff', 1.0), 0.004, 1)
    s, ink, ok = f - 0.066, paint('#0c2c47', 0.5, 0), paint('#0f6b46', 0.5, 0)
    box((0.94, 0.012, 0.44), (-0.04, s, lz + 0.12), ink, 0.02)
    box((0.09, 0.012, 0.2), (0.48, s, lz + 0.12), ink, 0.01)
    box((0.84, 0.012, 0.34), (-0.04, s - 0.006, lz + 0.12), glow('#c9f2ff', 0.8), 0.01)
    for i in range(4):
        box((0.165, 0.012, 0.26), (-0.345 + i * 0.203, s - 0.012, lz + 0.12), glow('#18b765', 0.9), 0.008, 1)
    for i in range(8):
        box((0.1, 0.012, 0.13), (-0.49 + i * 0.14, s, lz - 0.27), ink if i < 5 else glow('#8fe0ff', 0.7), 0.004, 1)
    # buttons
    cyl(0.18, 0.07, (-0.42, f - 0.02, 1.58), metal('#dfe5eb', 0.25, False), axis='y', bevel=0.02)
    cyl(0.12, 0.03, (-0.42, f - 0.06, 1.58), glow('#22e07a', 1.8), axis='y', bevel=0.008)
    for x in (0.1, 0.5):
        cyl(0.13, 0.07, (x, f - 0.02, 1.58), plastic('#8d99a8', 0.35), axis='y', bevel=0.025)
    # battery door: horizontal louvres
    prism(round_rect(1.48, 1.08, 0.07), 0.04, (0, f - 0.005, 0.72), plastic('#55616f', 0.4, 0.15), 0.015)
    for k in range(6):
        box((1.24, 0.02, 0.075), (0, f - 0.022, 0.34 + k * 0.15), cavity(), 0.01, 1)
        box((1.24, 0.05, 0.03), (0, f - 0.035, 0.392 + k * 0.15), plastic('#75818f', 0.4, 0.1), 0.01, 2)
    # side and top vents
    for j in range(9):
        for k in range(2):
            box((0.012, 0.1, 0.62), (W / 2 + 0.001, -0.72 + j * 0.2, 0.75 + k * 0.78), cavity(), 0.004, 1)
    box((0.012, 0.9, 0.4), (W / 2 + 0.002, 0.45, 2.6), plastic('#f4c21f', 0.45, 0), 0.003, 1)
    prism([(0.02, -0.14), (0.02, 0.0), (0.09, 0.0), (-0.02, 0.15), (-0.01, 0.03), (-0.08, 0.03)], 0.004, (0, 0, 0), ink, 0)
    bolt = bpy.context.scene.collection.objects[-1]
    bolt.location, bolt.rotation_euler = (W / 2 + 0.01, 0.2, 2.6), (0, 0, math.pi / 2)
    for k in range(3):
        box((0.004, 0.4, 0.04), (W / 2 + 0.01, 0.6, 2.5 + k * 0.1), ink, 0)
    top_vents(-W / 2 + 0.25, W / 2 - 0.25, 0.1, D / 2 - 0.15, H + b + 0.001, 6, 6)


def rack():
    """Full cabinet: posts, mounted gear, side panel, glass door standing open."""
    W, H, D = 2.3, 4.7, 2.1
    frame, dark, rail = paint('#5b6878', 0.4, 0.4), paint('#2a323c', 0.6, 0.2), metal('#aab3be', 0.32)
    x, y, b = W / 2, -D / 2, 0.16
    for i in (-1, 1):
        for j in (-1, 1):
            box((0.17, 0.17, H - 0.03), (i * (x - 0.095), j * (D / 2 - 0.095), b + H / 2), frame, 0.025)
            cyl(0.1, 0.09, (i * (x - 0.22), j * (D / 2 - 0.25), 0.1), metal('#8f99a6', 0.4, False), axis='x', bevel=0.02)
            cyl(0.1, 0.05, (i * (x - 0.22), j * (D / 2 - 0.25), 0.025), dark, bevel=0.01)
    for z in (b + 0.1, b + H - 0.1):
        box((W, D, 0.2), (0, 0, z), frame, 0.03)
    box((W - 0.3, 0.05, H - 0.38), (0, D / 2 - 0.05, b + H / 2), dark, 0)
    for i in (-1, 1):
        box((0.05, D - 0.32, H - 0.38), (i * (x - 0.06), 0, b + H / 2), paint('#6d7b8c', 0.42, 0.35), 0.01)
        box((0.13, 0.05, H - 0.38), (i * (x - 0.23), y + 0.17, b + H / 2), rail, 0.006)
    for k in range(16):  # side perforation
        box((0.01, 1.2, 0.05), (x - 0.034, 0.05, b + 1.1 + k * 0.16), cavity(), 0.003, 1)
    top_vents(-0.75, 0.75, -0.6, 0.7, b + H + 0.001, 8, 6)
    # mounted units, bottom to top
    w, f = W - 0.42, y + 0.1
    z = b + 0.24

    def unit(h, mat):
        nonlocal z
        c = z + h / 2
        box((w, 1.5, h - 0.03), (0, f + 0.75, c), mat, 0.015)
        z += h
        return c

    c = unit(0.72, paint('#3a4552', 0.45, 0.3))  # UPS
    prism(round_rect(0.62, 0.42, 0.04), 0.02, (-0.5, f - 0.01, c), glow('#5fd0ff', 1.3), 0.003, 1)
    vent_slots(0.0, 0.8, c - 0.24, c + 0.24, f, 7)
    for n in range(2):  # servers
        c = unit(0.56, metal('#b9c2cc', 0.34))
        for i in range(5):
            box((0.27, 0.04, 0.4), (-0.68 + i * 0.29, f - 0.012, c), paint('#3b4653', 0.4, 0.3), 0.012)
            box((0.17, 0.012, 0.14), (-0.68 + i * 0.29, f - 0.035, c - 0.06), cavity(), 0.004, 1)
            led(-0.68 + i * 0.29, c + 0.12, f - 0.028, '#3df58b' if (i + n) % 4 else '#4aa8ff', 0.035)
        box((0.08, 0.02, 0.36), (0.8, f - 0.006, c), glow('#2f8cff', 2.2), 0.006, 1)
    c = unit(0.4, paint('#cf2731', 0.4, 0.15))  # firewall
    for i in range(4):
        rj45(-0.1 + i * 0.25, c, f, 0.22, 0.22)
    prism(shield(0.24, 0.27), 0.03, (-0.62, f - 0.012, c), metal('#eef1f5', 0.24, False), 0.008)
    sw = []
    for n in range(2):  # switches
        c = unit(0.42, paint('#46607c', 0.42, 0.3))
        sw.append(c)
        for i in range(7):
            rj45(-0.62 + i * 0.22, c, f, 0.2, 0.24, '#3df58b' if (i + n) % 3 else '#ffb224')
        led(0.86, c, f, '#4aa8ff', 0.04)
    c = unit(0.42, paint('#c9d0da', 0.4, 0.3))  # patch panel
    for i in range(7):
        rj45(-0.66 + i * 0.22, c, f, 0.2, 0.22, None)
    for k, (i, j, n, col) in enumerate(((0, 1, 1, '#2f7bf6'), (2, 3, 1, '#ffb01f'), (4, 4, 0, '#ef4444'), (6, 6, 1, '#22b866'))):
        m, x1, x2 = plastic(col, 0.35, 0.2), -0.66 + i * 0.22, -0.62 + j * 0.22
        tube([(x1, f - 0.02, c), (x1, f - 0.16, c - 0.02), ((x1 + x2) / 2 + 0.07, f - 0.24, (c + sw[n]) / 2), (x2, f - 0.16, sw[n] - 0.02), (x2, f - 0.02, sw[n])], 0.034, m)
    # blanking panels fill what's left
    left = b + H - 0.2 - z
    c = unit(left, paint('#56636f', 0.45, 0.3))
    vent_slots(-0.8, 0.8, c - left * 0.28, c + left * 0.28, f, 14)
    # glass door, hinged on the left post, swung open
    dw, dh = W - 0.02, H - 0.06
    d = []
    for s in (0.05, dw - 0.05):
        d.append(box((0.12, 0.07, dh), (s, 0, dh / 2), frame, 0.015))
    for s in (0.06, dh - 0.06):
        d.append(box((dw - 0.18, 0.07, 0.12), (dw / 2, 0, s), frame, 0.015))
    d.append(box((dw - 0.2, 0.02, dh - 0.22), (dw / 2, 0, dh / 2), glass('#a9d4f2', 0.08, 0.2), 0))
    d.append(box((0.07, 0.14, 0.5), (dw - 0.06, 0, dh * 0.48), metal('#e1e6ec', 0.22, False), 0.02))
    pose(d, (-x + 0.02, y - 0.045, b + 0.03), (0, 0, math.radians(-94)))


def generic():
    """An unspecified network box: soft two-tone case, a few jacks, a status light."""
    W, H, D = 2.9, 1.1, 2.1
    y, b = -D / 2, 0.06
    prism(round_rect(W, H, 0.22), D, (0, 0, H / 2 + b), plastic('#a3aebb', 0.38, 0.15), 0.07, 5)
    prism(round_rect(W - 0.2, H - 0.2, 0.14), 0.06, (0, y - 0.0, H / 2 + b), paint('#3e4957', 0.42, 0.25), 0.02)
    f = y - 0.03
    rubber_feet(W / 2 - 0.4, D / 2 - 0.32, 0.14, 0.09)
    for i in range(4):
        rj45(-0.95 + i * 0.43, 0.49, f, 0.38, 0.38, '#3df58b' if i != 2 else '#ffb224')
    for i in range(4):
        led(-0.95 + i * 0.43, 0.87, f, '#3df58b' if i != 3 else '#4aa8ff', 0.045)
    cyl(0.19, 0.06, (0.98, f - 0.02, 0.56), metal('#dfe5eb', 0.25, False), axis='y', bevel=0.02)
    torus(0.125, 0.02, (0.98, f - 0.052, 0.56), glow('#4aa8ff', 2.6), axis='y', ring=8)
    top_vents(-W / 2 + 0.45, W / 2 - 0.45, 0.0, D / 2 - 0.3, H + b + 0.001, 10, 4, paint('#3b4552', 0.7, 0))


MODELS = {
    'router': router,
    'firewall': firewall,
    'access-point': access_point,
    'wireless-controller': wireless_controller,
    'load-balancer': load_balancer,
    'patch-panel': patch_panel,
    'ups': ups,
    'rack': rack,
    'generic': generic,
}
