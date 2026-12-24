"""
Cloud-networking concepts as desk miniatures.

One family: every piece stands on the same two-tier plinth (slate foot, a band of light in the
type's accent colour, brushed-aluminium top), with satin ceramic, tinted glass and blue light
above it. The silhouette and the accent tell the types apart.
"""
import studio
from studio import *

BLUE, CYAN, ICE = '#2f86ff', '#22c7f0', '#8fd6ff'
SLATE = '#46566b'

# ── Local kit ───────────────────────────────────────────────────────────────


def silver():
    return metal('#cdd4dd', 0.3)


def polished(color='#dfe4ea'):
    return metal(color, 0.18, False)


def ceramic(color='#f3f7fc'):
    return plastic(color, 0.32, 0.35)


def lume(color, strength=1.15):
    """A saturated light pipe. (The kit's `glow` also reflects the key light, which turns big
    lit areas pastel; this one only emits.)"""
    m = glow(color, strength)
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (0.01, 0.01, 0.01, 1)
    b.inputs['Roughness'].default_value = 0.5
    return m


def ombre(low, high, z0, z1):
    """Satin ceramic whose glaze deepens toward the bottom, so white volumes keep their form."""
    k = f'ombre{low}{high}{z0}{z1}'
    m, nt, b = studio._principled(k)
    b.inputs['Roughness'].default_value = 0.36
    b.inputs['Coat Weight'].default_value = 0.35
    b.inputs['Coat Roughness'].default_value = 0.2
    pos = nt.nodes.new('ShaderNodeNewGeometry')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    rng = nt.nodes.new('ShaderNodeMapRange')
    rng.inputs['From Min'].default_value, rng.inputs['From Max'].default_value = z0, z1
    mix = nt.nodes.new('ShaderNodeValToRGB')
    mix.color_ramp.interpolation = 'EASE'
    mix.color_ramp.elements[0].color, mix.color_ramp.elements[1].color = hexc(low), hexc(high)
    nt.links.new(pos.outputs['Position'], sep.inputs[0])
    nt.links.new(sep.outputs['Z'], rng.inputs['Value'])
    nt.links.new(rng.outputs['Result'], mix.inputs[0])
    nt.links.new(mix.outputs[0], b.inputs['Base Color'])
    return m


def rrect(w, h, r, n=10, cx=0, cy=0):
    """Rounded-rectangle contour, counter-clockwise."""
    r = min(r, w / 2, h / 2)
    out = []
    for k, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for i in range(n + 1):
            a = math.pi / 2 * (k + i / n)
            out.append((cx + sx * (w / 2 - r) + r * math.cos(a), cy + sy * (h / 2 - r) + r * math.sin(a)))
    return out


def candy(color):
    """Tinted lacquer over metal: deep colour that still catches the lights."""
    m = paint(color, 0.3, 0.55)
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Coat Weight'].default_value = 1.0
    b.inputs['Coat Roughness'].default_value = 0.04
    return m


def circle(r, n=72, cx=0, cy=0):
    return [(cx + r * math.cos(2 * math.pi * i / n), cy + r * math.sin(2 * math.pi * i / n)) for i in range(n)]


def fillet(pts, r, n=6):
    """Round every corner of a closed contour."""
    out, m = [], len(pts)
    for i in range(m):
        p, a, b = (Vector(pts[(i + k) % m]) for k in (0, -1, 1))
        da, db = a - p, b - p
        q = min(r, da.length * 0.45, db.length * 0.45)
        s, e = p + da.normalized() * q, p + db.normalized() * q
        for k in range(n + 1):
            t = k / n
            out.append(tuple(s * (1 - t) ** 2 + p * 2 * t * (1 - t) + e * t * t))
    return out


FRONT = (math.pi / 2, 0, 0)  # contour x,y → world x,z; thickness runs along y


def plate(contours, h, mat, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.02, seg=3):
    """Machined plate from closed contours (inner ones are holes), centred on its thickness."""
    cu = bpy.data.curves.new('plate', 'CURVE')
    cu.dimensions = '2D'
    cu.fill_mode = 'BOTH'
    bevel = min(bevel, h * 0.45)
    cu.extrude = h / 2 - bevel
    cu.bevel_depth = bevel
    cu.bevel_resolution = seg
    cu.offset = -bevel
    for c in contours:
        sp = cu.splines.new('POLY')
        sp.points.add(len(c) - 1)
        for p, q in zip(sp.points, c):
            p.co = (q[0], q[1], 0, 1)
        sp.use_cyclic_u = True
    cu.materials.append(mat)
    o = _link_obj(bpy.data.objects.new('plate', cu))
    o.location, o.rotation_euler = loc, rot
    return o


def _link_obj(o):
    bpy.context.scene.collection.objects.link(o)
    return o


def lathe(profile, mat, loc=(0, 0, 0), seg=96):
    """Solid of revolution about z from a closed (r, z) profile."""
    n = len(profile)
    vs = [(r * math.cos(a), r * math.sin(a), z) for i in range(seg) for a in [2 * math.pi * i / seg] for r, z in profile]
    fs = [(i * n + j, ((i + 1) % seg) * n + j, ((i + 1) % seg) * n + (j + 1) % n, i * n + (j + 1) % n) for i in range(seg) for j in range(n)]
    o = mesh_obj('lathe', vs, fs, mat, loc, smooth=True)
    e = o.modifiers.new('split', 'EDGE_SPLIT')
    e.split_angle = math.radians(40)
    return o


def plinth(contour, accent):
    """The family base. Returns the height of its top surface."""
    c = Vector((0, 0))
    grow = lambda d: [tuple(Vector(p) + (Vector(p) - c).normalized() * d) for p in contour]
    plate([grow(0)], 0.13, paint(SLATE, 0.36, 0.5), (0, 0, 0.065), bevel=0.03)
    plate([grow(-0.05)], 0.07, lume(accent, 1.25), (0, 0, 0.155), bevel=0.01)
    plate([grow(-0.01)], 0.1, silver(), (0, 0, 0.23), bevel=0.03)
    return 0.28


class turned:
    """Everything built inside the block is yawed about z by `deg`."""

    def __init__(self, deg):
        self.m = Matrix.Rotation(math.radians(deg), 4, 'Z')

    def __enter__(self):
        self.had = set(bpy.context.scene.objects)

    def __exit__(self, *_):
        bpy.context.view_layer.update()
        for o in set(bpy.context.scene.objects) - self.had:
            o.matrix_world = self.m @ o.matrix_world


def blob(balls, mat, z0, voxel=0.035, smooth=14):
    """Spheres (x, y, z, r) melted into one soft volume with a flat underside at z0."""
    vs, fs, seg, rings = [], [], 40, 20
    for x, y, z, r in balls:
        b = len(vs)
        for i in range(rings + 1):
            t = math.pi * (0.002 + 0.996 * i / rings)
            for j in range(seg):
                p = 2 * math.pi * j / seg
                vs.append((x + r * math.sin(t) * math.cos(p), y + r * math.sin(t) * math.sin(p), max(z0, z + r * math.cos(t))))
        for i in range(rings):
            for j in range(seg):
                k = (j + 1) % seg
                fs.append((b + i * seg + j, b + (i + 1) * seg + j, b + (i + 1) * seg + k, b + i * seg + k))
        fs.append(tuple(b + j for j in range(seg)))
        fs.append(tuple(b + rings * seg + j for j in reversed(range(seg))))
    o = mesh_obj('blob', vs, fs, mat, smooth=True)
    m = o.modifiers.new('melt', 'REMESH')
    m.mode, m.voxel_size, m.use_smooth_shade = 'VOXEL', voxel, True
    s = o.modifiers.new('soften', 'SMOOTH')
    s.factor, s.iterations = 0.5, smooth
    return o


# The big continents, coarse (lon, lat) outlines: plenty at icon size.
LAND = [
    # Africa
    [(-6, 35.5), (3, 37), (10.5, 37), (11, 33.5), (20, 31), (23, 32.8), (32, 31.2), (35, 28), (37.5, 21), (43, 12), (51, 11.8), (47, 4), (41, -2), (39, -6), (40.5, -15), (35, -20), (35.3, -24), (32, -28.5), (27, -33.8), (19, -34.7), (17, -30), (14.5, -22.5), (12, -17), (13.5, -9), (9, -1), (9.5, 4), (4.5, 6.3), (-4, 5), (-8, 4.4), (-13, 8.5), (-17, 14.5), (-17, 21), (-13, 27.5), (-9.5, 31)],
    # Eurasia
    [(-9.5, 37), (-9, 43.3), (-1.5, 43.5), (-4.5, 48.4), (2, 51), (8.5, 54), (8.3, 57), (10.5, 57.5), (10.5, 54.2), (19, 54.5), (22, 58), (29, 60), (22, 60.5), (25.5, 65.5), (21.5, 64), (17.5, 61.5), (18.5, 59.5), (16, 56.5), (13, 55.5), (10.5, 59.2), (6, 58.3), (5, 61.5), (12, 66), (19, 70), (28, 71), (41, 67), (34, 64.5), (44, 66), (47, 68), (60, 69), (68, 73), (81, 73), (104, 77.5), (113, 74), (140, 72.5), (170, 69.5), (180, 68.5), (180, 65), (170, 60), (163, 59), (161, 54), (156, 51.5), (156, 57), (161, 61.5), (143, 59), (136, 54.5), (141, 52), (139, 47), (130, 42.5), (129, 36), (126, 34.7), (125, 39.5), (118, 39), (122, 37), (119, 35), (122, 30.5), (118.5, 24.5), (110, 21), (106, 19.5), (109, 12.5), (105, 9), (100.5, 13), (103.5, 2), (100, 7), (98, 16), (91, 22.5), (86, 20), (80, 15), (77.5, 8), (73, 17.5), (70, 21.5), (66.5, 25.2), (57, 26.5), (51, 28), (48, 30), (51, 25), (56, 26), (59.5, 22.5), (55, 17.5), (45, 13), (42.5, 15.5), (39, 21.5), (35, 28), (34.5, 32), (36, 36.5), (30, 36.5), (26.5, 39.5), (41, 41.5), (37, 45.5), (31, 46.5), (28, 42.5), (26, 40.5), (23, 40), (23, 36.6), (19.5, 41), (13.5, 45.5), (18, 40.2), (16, 38), (12, 42), (8.5, 44.3), (3, 43), (-0.5, 39), (-2, 36.8), (-5.5, 36)],
    # North America
    [(-168, 66), (-156, 71), (-128, 70), (-114, 68), (-95, 72), (-82, 68), (-94, 59), (-82, 55), (-79, 52), (-77, 62), (-65, 59), (-56, 52), (-66, 49.5), (-61, 46), (-70, 43), (-74, 40), (-76, 35), (-81, 31), (-80.3, 25.3), (-82.8, 28.5), (-85, 30), (-94, 29.5), (-97.5, 26), (-97, 20), (-91, 18.7), (-87, 21.4), (-88.5, 16), (-83.5, 15), (-82, 9), (-77.5, 8.5), (-81, 7.5), (-86, 11), (-94, 16), (-105.5, 20.5), (-114, 31), (-110, 23), (-117, 33), (-124, 40), (-124, 48), (-134, 57), (-151, 60), (-164, 55), (-158, 59), (-165, 62)],
    # South America
    [(-77.5, 8), (-72, 12), (-62, 10.7), (-51, 4.5), (-50, 0), (-35, -6), (-39, -14), (-41, -22), (-48.5, -27), (-54, -34), (-58, -38.5), (-65, -42), (-68.5, -52), (-72, -53.5), (-75, -47), (-71.5, -30), (-70.5, -18), (-76, -14), (-81, -5), (-80, 1)],
    # Greenland, Britain, Ireland, Iceland, Madagascar, Australia, Borneo, Sumatra, New Guinea, Japan
    [(-72, 78), (-58, 82), (-30, 83.5), (-18, 78), (-22, 70), (-40, 65), (-44, 60), (-52, 65), (-55, 71)],
    [(-5.5, 50), (1.3, 51.2), (1.5, 52.8), (-1.5, 55), (-2, 57.6), (-5, 58.5), (-5.5, 55.5), (-3, 53.5), (-4.8, 52)],
    [(-10, 52), (-6.3, 52.2), (-6, 54.5), (-8, 55.2), (-10, 54)],
    [(-24, 65), (-18, 66.4), (-14, 65), (-18, 63.4), (-22, 64)],
    [(44, -25), (47, -25), (50.4, -15.5), (49, -12), (44.5, -17)],
    [(114, -22), (122, -18), (129, -15), (136, -12), (141, -17.5), (142.5, -11), (146, -19), (153, -26), (150, -37), (143, -38.7), (138, -34), (131, -31.5), (118, -35), (115, -33)],
    [(109, 1), (117, 7), (118, 1), (115, -4), (110, -2)],
    [(95.5, 5.5), (104, -2), (105.5, -6), (101, -3)],
    [(131, -1), (141, -2.7), (148, -9), (139, -8)],
    [(130, 32), (136, 34), (140.5, 35.5), (142, 40), (145, 43.5), (141.5, 45), (139.5, 39), (135, 35.7)],
]


class Globe:
    """A globe with raised continents; `lon0` faces the camera side, `tilt` leans it back."""

    def __init__(self, r, loc, lon0=8, facing=36, tilt=0, sea=None, land=None, lines=True, step=1.5):
        self.r, self.loc = r, Vector(loc)
        self.off = math.radians(facing - 90 - lon0)
        az = math.radians(facing)
        self.rot = Matrix.Rotation(math.radians(tilt), 3, Vector((math.cos(az), math.sin(az), 0)))
        sphere(r, loc, sea or plastic('#1766d8', 0.28, 0.5), seg=96)
        self._land(step, land or ceramic('#d3deea'))
        if lines:
            m = plastic('#5aa2f5', 0.35, 0.2)
            for lat in (-60, -30, 0, 30, 60):
                self._line([(lon, lat) for lon in range(0, 360, 5)], m)
            for lon in range(0, 180, 30):
                self._line([(lon, a) if a <= 90 else (lon + 180, 180 - a) for a in range(-90, 270, 5)], m)

    def at(self, lon, lat, k=1.0):
        a, b = math.radians(lon) + self.off, math.radians(lat)
        v = Vector((math.cos(b) * math.cos(a), math.cos(b) * math.sin(a), math.sin(b)))
        return self.loc + self.rot @ v * (self.r * k)

    def _line(self, ll, mat):
        o = tube([self.at(*p, 1.0) for p in ll], self.r * 0.007, mat, smooth=False)
        o.data.splines[0].use_cyclic_u = True

    def _land(self, step, mat):
        """Grid cells inside the outlines, with rim vertices pulled onto the coastline."""
        import numpy as np

        vs, fs = [], []
        for poly in LAND:
            P = np.array(poly, float)
            Q = np.roll(P, -1, 0)

            def sd(p):
                """(signed distance, nearest point): negative inside."""
                d = Q - P
                t = np.clip(((p - P) * d).sum(1) / (d * d).sum(1), 0, 1)
                near = P + d * t[:, None]
                dist = np.hypot(*(p - near).T)
                i = dist.argmin()
                cross = ((P[:, 1] > p[1]) != (Q[:, 1] > p[1])) & (p[0] < (Q[:, 0] - P[:, 0]) * (p[1] - P[:, 1]) / (Q[:, 1] - P[:, 1] + 1e-12) + P[:, 0])
                return (-dist[i] if cross.sum() % 2 else dist[i]), near[i]

            x0, y0 = P.min(0) - step
            nx, ny = (np.ceil((P.max(0) + step - (x0, y0)) / step)).astype(int)
            ids, cells = {}, []
            for i in range(nx):
                for j in range(ny):
                    if sd(np.array((x0 + (i + 0.5) * step, y0 + (j + 0.5) * step)))[0] < 0:
                        cells.append((i, j))
            have = set(cells)
            for i, j in cells:
                q = []
                for di, dj in ((0, 0), (1, 0), (1, 1), (0, 1)):
                    k = (i + di, j + dj)
                    if k not in ids:
                        p = np.array((x0 + k[0] * step, y0 + k[1] * step))
                        if not {(k[0] - 1, k[1] - 1), (k[0], k[1] - 1), (k[0] - 1, k[1]), k} <= have:
                            p = p + (sd(p)[1] - p) * 0.8
                        ids[k] = len(vs)
                        vs.append(tuple(self.at(float(p[0]), min(float(p[1]), 89), 1.022)))
                    q.append(ids[k])
                fs.append(tuple(q))
        o = mesh_obj('land', vs, fs, mat, smooth=True)
        s = o.modifiers.new('thick', 'SOLIDIFY')
        s.thickness, s.offset = self.r * 0.05, -1
        e = o.modifiers.new('split', 'EDGE_SPLIT')
        e.split_angle = math.radians(45)

    def arc(self, a, b, mat, lift=0.28, r=0.02, n=24):
        """A great-circle hop between two (lon, lat) points, bowed away from the surface."""
        u, v = (self.at(*p) - self.loc for p in (a, b))
        w = u.angle(v)
        pts = []
        for i in range(n + 1):
            t = i / n
            d = (u * math.sin((1 - t) * w) + v * math.sin(t * w)) / math.sin(w)
            pts.append(self.loc + d * (1.0 + lift * math.sin(math.pi * t) ** 0.8))
        return tube(pts, r, mat, smooth=False)

    def node(self, p, mat, r=0.05):
        sphere(r, self.at(*p, 1.03), mat, seg=24)


def padlock(w, loc, body, shackle, key=None, d=None):
    """A front-facing padlock; `loc` is the bottom centre of its body, `w` the body width."""
    x, y, z = loc
    h, d = w * 0.8, d or w * 0.42
    plate([rrect(w, h, w * 0.14)], d, body, (x, y, z + h / 2), FRONT, bevel=w * 0.05)
    R, zt = w * 0.29, z + h
    leg = w * 0.24
    pts = [(x - R, y, zt - 0.04)] + [(x - R * math.cos(a), y, zt + leg + R * math.sin(a)) for a in (math.pi * i / 16 for i in range(17))] + [(x + R, y, zt - 0.04)]
    tube(pts, w * 0.085, shackle, smooth=False).data.splines[0].use_smooth = True
    for s in (-1, 1):
        cyl(w * 0.12, 0.02, (x + s * R, y, zt + 0.006), shackle, bevel=0.005)
    k, f = key or cavity(), y - d / 2
    cyl(w * 0.2, 0.02, (x, f - 0.004, z + h * 0.54), polished(), 'y', bevel=0.008)
    cyl(w * 0.095, 0.02, (x, f - 0.012, z + h * 0.6), k, 'y', bevel=0.002)
    box((w * 0.085, 0.02, h * 0.26), (x, f - 0.012, z + h * 0.45), k, 0.003, 1)


def arrow(l, h, head, shaft):
    """Contour of an arrow pointing +x, centred."""
    hh = shaft / 2
    return [(-l / 2, -hh), (l / 2 - head, -hh), (l / 2 - head, -h / 2), (l / 2, 0), (l / 2 - head, h / 2), (l / 2 - head, hh), (-l / 2, hh)]


# ── Models ──────────────────────────────────────────────────────────────────


def cloud():
    """A satin ceramic cloud on a lit rim."""
    t = plinth(rrect(3.0, 1.6, 0.8, 20), BLUE)
    plate([rrect(2.5, 0.96, 0.48, 16)], 0.1, lume('#3fa2ff', 1.3), (0, 0.04, t + 0.04), bevel=0.02)
    z = t + 0.08
    blob([
        (-1.1, 0.06, z + 0.36, 0.42), (-0.62, 0.08, z + 0.8, 0.52), (0.16, 0.1, z + 1.14, 0.68), (0.82, 0.06, z + 0.74, 0.46), (1.14, 0.04, z + 0.32, 0.38),
        (-0.66, -0.1, z + 0.36, 0.46), (-0.06, -0.14, z + 0.5, 0.56), (0.55, -0.1, z + 0.4, 0.48),
    ], ombre('#7fb4f5', '#f3f8ff', z - 0.1, z + 1.15), z, 0.03, 12)


def isp():
    """Provider: a globe wrapped in lit routes beside a lattice transmission mast."""
    A = '#ff8a1f'
    t = plinth(rrect(3.5, 1.7, 0.85, 20), A)
    lathe([(0, 0), (0.62, 0), (0.62, 0.05), (0.42, 0.12), (0.36, 0.22), (0, 0.22)], polished(), (-0.5, 0, t))
    g = Globe(1.12, (-0.5, 0, t + 1.27), lon0=5, tilt=14)
    lit = lume(A, 1.2)
    hops = [((-75, 41), (-1, 52)), ((-1, 52), (32, 30)), ((-47, -20), (4, 7)), ((32, 30), (72, 20)), ((4, 7), (28, -27)), ((-75, 41), (-47, -20))]
    for a, b in hops:
        g.arc(a, b, lit, 0.2, 0.032)
    for p in {p for h in hops for p in h}:
        g.node(p, lit, 0.075)
    # Mast: three tapering legs, bracing, drums and a beacon.
    mx, top, steel = 1.25, 2.55, polished('#c5cdd7')
    cyl(0.34, 0.08, (mx, 0, t + 0.035), paint(SLATE, 0.36, 0.5))
    leg = lambda k, u: Vector((mx, 0, t + 0.07 + u * top)) + Vector((math.cos(k * 2.0944 - 0.9), math.sin(k * 2.0944 - 0.9), 0)) * (0.26 * (1 - u) + 0.05 * u)
    for k in range(3):
        tube([leg(k, 0), leg(k, 1)], 0.028, steel, smooth=False)
    lv = [0, 0.2, 0.38, 0.54, 0.69, 0.82, 0.93]
    for a, b in zip(lv, lv[1:]):
        for k in range(3):
            tube([leg(k, a), leg((k + 1) % 3, b)], 0.015, steel, smooth=False)
            tube([leg(k, b), leg((k + 1) % 3, b)], 0.015, steel, smooth=False)
    tip = t + 0.07 + top
    cyl(0.07, 0.05, (mx, 0, tip), steel)
    cyl(0.018, 0.3, (mx, 0, tip + 0.16), steel, bevel=0)
    sphere(0.075, (mx, 0, tip + 0.36), lit, seg=24)
    for u, a, r in ((0.8, 20, 0.21), (0.62, 75, 0.18)):
        a = math.radians(a)
        d = Vector((math.sin(a), -math.cos(a), 0))
        c = Vector((mx, 0, t + 0.07 + u * top)) + d * 0.2
        for m, h, off, rr in ((ceramic(), 0.12, 0, r), (plastic('#cfe0f2', 0.4), 0.02, 0.062, r * 0.86)):
            o = cyl(rr, h, c + d * off, m, bevel=0.02)
            o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()


def vpc():
    """Private network: a cloud and its linked nodes sealed in a framed glass case."""
    A = '#7c4dff'
    t = plinth(rrect(2.7, 2.7, 0.34), A)
    S, H = 1.14, 2.08  # half-width, height of the case
    fr = polished('#d3dae3')
    z1 = t + H
    for i in (-1, 1):
        for j in (-1, 1):
            cyl(0.04, H, (i * S, j * S, t + H / 2), fr, bevel=0.005)
    plate([rrect(2 * S + 0.14, 2 * S + 0.14, 0.12), rrect(2 * S - 0.07, 2 * S - 0.07, 0.05)], 0.09, fr, (0, 0, z1), bevel=0.02)
    plate([rrect(2 * S + 0.16, 2 * S + 0.16, 0.12), rrect(2 * S - 0.1, 2 * S - 0.1, 0.05)], 0.08, fr, (0, 0, t + 0.04), bevel=0.02)
    # Clear toward the viewer, tinted behind: reads as glass without fogging what's inside.
    clear, tint = glass('#e4dcff', 0.04, 0.03), glass('#9f86ff', 0.08, 0.42)
    zc, zh = t + H / 2 + 0.015, H - 0.13
    box((2 * S - 0.1, 0.02, zh), (0, -S, zc), clear, 0)
    box((0.02, 2 * S - 0.1, zh), (S, 0, zc), clear, 0)
    box((2 * S - 0.1, 0.02, zh), (0, S, zc), tint, 0)
    box((0.02, 2 * S - 0.1, zh), (-S, 0, zc), tint, 0)
    box((2 * S - 0.08, 2 * S - 0.08, 0.02), (0, 0, z1), clear, 0)
    zc = t + 1.02
    with turned(33):
        blob([(-0.6, 0, zc + 0.24, 0.3), (-0.24, 0.02, zc + 0.48, 0.42), (0.26, 0, zc + 0.4, 0.38), (0.6, 0, zc + 0.21, 0.27), (0, -0.06, zc + 0.24, 0.36), (0.3, -0.06, zc + 0.22, 0.32)],
             ombre('#8fb6ff', '#f5f9ff', zc - 0.05, zc + 0.7), zc, 0.022, 10)
    lit = lume(A, 1.3)
    hub = t + 0.4
    cyl(0.055, zc - t, (0, 0, (t + zc) / 2 + 0.01), lit, bevel=0)
    sphere(0.13, (0, 0, hub), lit, seg=32)
    for x, y in ((-0.72, -0.72), (0.72, -0.72), (0.72, 0.72), (-0.72, 0.72)):
        box((0.5, 0.5, 0.34), (x, y, t + 0.18), plastic('#1f74f0', 0.28, 0.4), 0.06)
        box((0.3, 0.3, 0.03), (x, y, t + 0.355), lume('#5ce0ff', 1.2), 0.01)
        k = 0.2  # run just inside the cube
        tube([(0, 0, t + 0.2), (x * (1 - k), y * (1 - k), t + 0.2)], 0.035, lit, smooth=False)


def cloud_subnet():
    """One segment: a machined tray with a grid of lit modules on etched traces."""
    A = '#14c8b8'
    t = plinth(rrect(3.0, 3.0, 0.3), A)
    plate([rrect(2.9, 2.9, 0.26), rrect(2.6, 2.6, 0.16)], 0.26, silver(), (0, 0, t + 0.13), bevel=0.035)
    plate([rrect(2.62, 2.62, 0.16)], 0.03, paint('#22405c', 0.35, 0.5), (0, 0, t + 0.01), bevel=0.004)
    p = 0.84
    lit = lume('#22d8c6', 1.2)
    for i in (-1, 0, 1):
        for s in (-1, 1):
            box((p * 2, 0.045, 0.03), (0, i * p + s * 0.1, t + 0.035), lit, 0.004, 1)
            box((0.045, p * 2, 0.03), (i * p + s * 0.1, 0, t + 0.035), lit, 0.004, 1)
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            h = 0.4
            x, y = i * p, j * p
            box((0.6, 0.6, h), (x, y, t + 0.03 + h / 2), ceramic('#e9f1fa'), 0.07, 4)
            box((0.42, 0.42, 0.03), (x, y, t + 0.03 + h + 0.005), lume(A if (i, j) != (1, -1) else '#ffab1a', 1.2), 0.012)


def internet_gateway():
    """A lit portal with the globe coming through it."""
    A = CYAN
    t = plinth(circle(1.55, 96), A)
    with turned(24):
        def arch(w, h):
            r = w / 2
            return [(r, 0)] + [(r * math.cos(math.pi * i / 32), h - r + r * math.sin(math.pi * i / 32)) for i in range(33)] + [(-r, 0)]
        plate([arch(2.5, 2.75) + arch(1.72, 2.36)[::-1]], 0.56, silver(), (0, 0.25, t), FRONT, bevel=0.05)
        plate([arch(2.26, 2.63) + arch(1.96, 2.48)[::-1]], 0.05, paint('#2b63b8', 0.35, 0.5), (0, -0.04, t), FRONT, bevel=0.01)
        plate([arch(1.74, 2.37) + arch(1.6, 2.3)[::-1]], 0.4, lume('#a5f0ff', 1.3), (0, 0.25, t), FRONT, bevel=0.01)
        # Stepped rings of light, brightest at the far end: a tunnel rather than a wall.
        for w, h, y, c in ((1.62, 2.31, 0.44, '#1261d6'), (1.34, 2.12, 0.40, '#1f8df0'), (1.04, 1.9, 0.36, '#4cc6fb'), (0.72, 1.66, 0.32, '#b4f1ff')):
            plate([arch(w, h)], 0.04, lume(c, 1.05), (0, y, t), FRONT, bevel=0.004)
        lathe([(0, 0), (0.42, 0), (0.42, 0.05), (0.26, 0.1), (0.2, 0.2), (0, 0.2)], polished(), (0, -0.22, t))
        for k in range(2):
            v = -0.86 - k * 0.27
            plate([[(-0.34, v + 0.19), (0, v - 0.03), (0.34, v + 0.19), (0.34, v + 0.05), (0, v - 0.17), (-0.34, v + 0.05)]], 0.03, lume('#8fecff', 1.3), (0, 0, t + 0.012), bevel=0.004)
    c = Matrix.Rotation(math.radians(24), 3, 'Z') @ Vector((0, -0.22, t + 0.84))
    Globe(0.68, c, lon0=8, tilt=12, step=2)


def nat_gateway():
    """Many private lines in, one public line out, swapped by the block between."""
    A = '#ffab1a'
    t = plinth(rrect(3.9, 1.7, 0.4), A)
    zc = t + 0.88
    body = paint('#3f6fb5', 0.34, 0.45)
    box((1.36, 1.24, 1.5), (0, 0, t + 0.75), body, 0.1, 5)
    for s in (-1, 1):
        box((0.1, 1.32, 1.58), (s * 0.6, 0, t + 0.79), silver(), 0.04)
    f = -0.62
    for s, c in ((1, '#35dcff'), (-1, A)):
        o = plate([fillet(arrow(0.92, 0.46, 0.34, 0.18), 0.03)], 0.08, lume(c, 1.15), (0, f - 0.03, zc + s * 0.27 - 0.08), FRONT, bevel=0.015)
        if s < 0:
            o.rotation_euler = (math.pi / 2, 0, math.pi)
            o.location.y = f - 0.03
    # In: a comb of slim lit pipes held by an end rack.
    box((0.14, 1.36, 1.36), (-1.68, 0, t + 0.68), silver(), 0.04)
    for j in (-1, 0, 1):
        for k in (-1, 0, 1):
            y, z = j * 0.42, zc - 0.08 + k * 0.4
            cyl(0.085, 1.1, (-1.15, y, z), lume('#1fa9f2', 1.15), 'x', bevel=0)
            cyl(0.125, 0.1, (-1.57, y, z), polished(), 'x')
            cyl(0.125, 0.1, (-0.68, y, z), polished(), 'x')
    # Out: one fat pipe with bolted flanges and a lit bore.
    pz = zc - 0.1
    cyl(0.36, 1.0, (1.1, 0, pz), polished('#d6dce4'), 'x', bevel=0.01, verts=72)
    for x, r in ((0.72, 0.5), (1.6, 0.56)):
        cyl(r, 0.13, (x, 0, pz), silver(), 'x', bevel=0.025, verts=72)
    cyl(0.39, 0.16, (1.18, 0, pz), lume(A, 1.15), 'x', bevel=0.02, verts=72)
    cyl(0.38, 0.03, (1.672, 0, pz), lume(A, 1.15), 'x', bevel=0.005, verts=72)
    for i in range(8):
        a = math.pi * (i + 0.5) / 4
        cyl(0.045, 0.05, (1.68, 0.47 * math.cos(a), pz + 0.47 * math.sin(a)), polished(), 'x', verts=6)
    box((0.3, 0.5, pz - 0.36 - t + 0.06), (1.3, 0, t + (pz - 0.3 - t) / 2), silver(), 0.03)


def route_table():
    """A signpost: each arm a route, each with its destination line."""
    A = '#a3d926'
    t = plinth(circle(0.92, 80), A)
    steel = polished('#ccd3dc')
    top = 3.1
    cyl(0.36, 0.06, (0, 0, t + 0.03), steel, bevel=0.02)
    cyl(0.2, 0.22, (0, 0, t + 0.15), steel, bevel=0.03, r2=0.16)
    cyl(0.1, top, (0, 0, t + top / 2), steel, bevel=0.01)
    sphere(0.17, (0, 0, t + top + 0.08), plastic('#8ccb1c', 0.2, 0.8), seg=40)
    L, h = 2.1, 0.62
    for z, s, c, yaw in ((2.62, 1, '#2f86ff', 30), (1.86, -1, '#8ccb1c', 42), (1.1, 1, '#ff9a24', 24)):
        zc = t + z
        with turned(yaw):
            cx = s * 0.42
            pent = [(-L / 2, -h / 2), (L / 2 - 0.38, -h / 2), (L / 2, 0), (L / 2 - 0.38, h / 2), (-L / 2, h / 2)]
            shape = lambda k: fillet([(s * x - s * math.copysign(k, x) * (1.0 if abs(x) < L / 2 or x < 0 else 1.5), y - math.copysign(k, y) * (y != 0)) for x, y in pent], 0.05)
            plate([shape(0)], 0.3, polished('#dfe5ec'), (cx, 0, zc), FRONT, bevel=0.03)
            for f in (-1, 1):
                plate([shape(0.05)], 0.03, paint(c, 0.32, 0.2), (cx, f * 0.155, zc), FRONT, bevel=0.01)
            w = ceramic('#ffffff')
            box((0.78, 0.03, 0.12), (cx - s * 0.42, -0.175, zc), w, 0.012)
            plate([fillet([(s * x, y) for x, y in arrow(0.62, 0.42, 0.28, 0.13)], 0.02)], 0.03, w, (cx + s * 0.46, -0.175, zc), FRONT, bevel=0.008)
        for dz in (-1, 1):
            cyl(0.15, 0.07, (0, 0, zc + dz * (h / 2 + 0.036)), steel)


def security_group():
    """A glass-faced shield with a padlock at its heart."""
    A = '#22c55e'
    t = plinth(circle(1.0, 80), A)

    def shield(k, half=0):
        q = lambda a, b, c, n=14: [tuple(Vector(a) * (1 - u) ** 2 + Vector(b) * 2 * u * (1 - u) + Vector(c) * u * u) for u in (i / n for i in range(n + 1))]
        right = q((0, 1.36), (0.5, 1.08), (1.12, 1.08)) + q((1.12, 0.25), (1.08, -0.85), (0, -1.45))
        left = [(-x, y) for x, y in reversed(right)]
        c = {0: right + left[1:-1], 1: right, -1: left}[half]
        return [(x * k, (y - 0.02) * k) for x, y in c]

    zc = t + 1.62
    with turned(26):
        box((0.95, 0.72, 0.26), (0, 0, t + 0.12), silver(), 0.05)
        plate([shield(1)], 0.3, polished('#cbd3dd'), (0, 0.05, zc), FRONT, bevel=0.06, seg=5)
        plate([shield(1), shield(0.86)[::-1]], 0.12, silver(), (0, -0.14, zc), FRONT, bevel=0.035)
        for half, c in ((1, '#0fae58'), (-1, '#1769e0')):
            # Gently domed faces, meeting at the centre line, so the lacquer picks up a gradient.
            ring, K = shield(0.875, half), 14
            m = len(ring)
            vs = [(x * k / K, -0.15 - 0.2 * (1 - (k / K) ** 2), z * k / K) for k in range(1, K + 1) for x, z in ring] + [(0, -0.35, 0)]
            fs = [(k * m + i, k * m + i + 1, (k + 1) * m + i + 1, (k + 1) * m + i) for k in range(K - 1) for i in range(m - 1)]
            fs += [(len(vs) - 1, i + 1, i) for i in range(m - 1)]
            mesh_obj('face', vs, [f if half < 0 else f[::-1] for f in fs], candy(c), (0, 0, zc), smooth=True)
        plate([shield(0.89), shield(0.845)[::-1]], 0.06, polished(), (0, -0.19, zc), FRONT, bevel=0.012)
        padlock(0.9, (0, -0.38, zc - 0.5), ceramic('#f5f8fc'), polished(), lume('#12b558', 1.0), d=0.26)


def vpn_gateway():
    """A glass tunnel carrying a protected stream, under lock."""
    A = '#4f5dff'
    t = plinth(rrect(3.8, 2.1, 0.5, 14), A)
    yc, zc, R, L = 0.28, t + 0.98, 0.72, 3.0
    fr, navy = silver(), paint('#2b3f78', 0.34, 0.5)
    for s in (-1, 1):
        x = s * L / 2
        lathe([(R - 0.1, -0.17), (R + 0.12, -0.17), (R + 0.12, 0.17), (R - 0.1, 0.17)], fr, (x, yc, zc)).rotation_euler = (0, math.pi / 2, 0)
        lathe([(0.3, -0.06), (R - 0.09, -0.06), (R - 0.09, 0.06), (0.3, 0.06)], navy, (x, yc, zc)).rotation_euler = (0, math.pi / 2, 0)
        torus(0.33, 0.055, (x + s * 0.07, yc, zc), polished(), 'x')
        for i in range(6):
            a = math.pi * (i + 0.5) / 3
            cyl(0.045, 0.05, (x + s * 0.075, yc + 0.49 * math.cos(a), zc + 0.49 * math.sin(a)), polished(), 'x', verts=24)
        box((0.3, 1.0, 0.36), (x, yc, t + 0.17), navy, 0.05)
    for x in (-0.55, 0.55):
        torus(R + 0.01, 0.05, (x, yc, zc), polished(), 'x', 96)
    n = 72
    vs = [(s * (L / 2 - 0.1), R * math.cos(2 * math.pi * i / n), R * math.sin(2 * math.pi * i / n)) for i in range(n) for s in (-1, 1)]
    mesh_obj('pipe', vs, [(2 * i, 2 * i + 1, (2 * i + 3) % (2 * n), (2 * i + 2) % (2 * n)) for i in range(n)], glass('#7f95ff', 0.05, 0.2), (0, yc, zc), smooth=True)
    cyl(0.25, L + 0.3, (0, yc, zc), lume('#22bdff', 1.25), 'x', bevel=0.06, verts=96, seg=4)
    for i in range(5):
        torus(0.36, 0.055, (-1.1 + i * 0.55, yc, zc), lume('#7a4dff', 1.3), 'x')
    padlock(1.0, (0.45, -0.72, t), metal('#f0b429', 0.26, False), polished(), d=0.36)


def object_storage():
    """A bucket heaped with uniform objects."""
    A = '#ff5c8a'
    t = plinth(circle(1.18, 96), BLUE)
    r0, r1, H, w = 0.8, 1.16, 1.7, 0.05
    rad = lambda z: r0 + (r1 - r0) * z / H
    lathe([(r0, 0.02), (r1, H), (r1 - w, H), (r0 - w, 0.08), (0, 0.08), (0, 0.02)], glass('#3d97ff', 0.1, 0.42), (0, 0, t))
    lathe([(r0 - 0.02, 0), (r0 + 0.06, 0), (rad(0.2) + 0.05, 0.2), (rad(0.2) - 0.01, 0.2)], silver(), (0, 0, t))
    torus(r1 - 0.01, 0.075, (0, 0, t + H), polished(), 'z', 96)
    zb = 1.05
    lathe([(rad(zb), zb), (rad(zb) + 0.04, zb), (rad(zb + 0.12) + 0.04, zb + 0.12), (rad(zb + 0.12), zb + 0.12)], silver(), (0, 0, t))
    for s in (-1, 1):
        cyl(0.13, 0.12, (s * (r1 + 0.05), 0, t + H - 0.16), polished(), 'x', bevel=0.02)
    tilt = math.radians(38)
    P = lambda a: (1.2 * math.cos(a), 1.2 * math.sin(a) * math.sin(tilt), t + H - 0.16 + 1.2 * math.sin(a) * math.cos(tilt))
    tube([P(math.pi * i / 40) for i in range(41)], 0.045, polished(), smooth=False).data.splines[0].use_smooth = True
    tube([P(math.pi * i / 40) for i in range(16, 25)], 0.09, plastic('#2f86ff', 0.35, 0.3), smooth=False)
    rnd = random.Random(4)
    mats = [plastic('#ffffff', 0.3, 0.4), plastic('#2f86ff', 0.3, 0.4), plastic('#19c3e6', 0.3, 0.4), plastic('#ffb02e', 0.3, 0.4), plastic(A, 0.3, 0.4)]
    s, n = 0.4, 0
    for lay in range(5):
        z = 0.1 + s / 2 + lay * (s + 0.004)
        lim = rad(z - s / 2) - w - 0.02 if lay < 4 else 0.95
        for i in range(-3, 4):
            for j in range(-3, 4):
                x, y = i * 0.46 + (lay % 2) * 0.04, j * 0.46 - (lay % 2) * 0.04
                if math.hypot(abs(x) + s * 0.49, abs(y) + s * 0.49) < lim:
                    box((s, s, s), (x, y, t + z), mats[(i * 2 + j + lay * 3 + n) % 5], 0.04, 3, (0, 0, rnd.uniform(-0.12, 0.12)))


MODELS = {
    'cloud': cloud,
    'isp': isp,
    'vpc': vpc,
    'cloud-subnet': cloud_subnet,
    'internet-gateway': internet_gateway,
    'nat-gateway': nat_gateway,
    'route-table': route_table,
    'security-group': security_group,
    'vpn-gateway': vpn_gateway,
    'object-storage': object_storage,
}
