"""Benchmark models: the quality bar the rest of the set is held to."""
from studio import *


def switch():
    """48-port access switch: copper bank, four uplinks, vented cover."""
    W, H, D = 4.4, 0.86, 2.0  # squatter than life: the port side must dominate at 72 px
    y = -D / 2
    body, face = paint('#46525f'), paint('#2a323c', 0.5, 0.2)
    box((W, D, H), (0, 0, H / 2 + 0.03), body, 0.03)
    box((W - 0.06, 0.05, H - 0.06), (0, y - 0.01, H / 2 + 0.03), face, 0.015)
    f = y - 0.035
    rack_ears(W / 2, H + 0.02, y + 0.02)
    cols, pw = 12, 0.232
    x0 = -W / 2 + 0.62
    for i in range(cols):
        x = x0 + i * pw + (i // 4) * 0.08
        for r in (0, 1):
            on = (i * 7 + r * 3) % 5
            rj45(x, 0.28 + r * 0.33, f, 0.215, 0.27, '#3df58b' if on else '#ffb224')
    for i in range(4):
        sfp(W / 2 - 0.5 + (i % 2) * 0.29, 0.28 + (i // 2) * 0.33, f, 0.26, 0.26, module=i in (0, 3))
    for i, c in enumerate(('#3df58b', '#3df58b', '#4aa8ff')):
        led(-W / 2 + 0.2, 0.24 + i * 0.2, f, c, 0.045)
    box((0.16, 0.02, 0.05), (-W / 2 + 0.38, f, 0.66), plastic('#0f8fa8'), 0.006)
    top_vents(-W / 2 + 0.35, W / 2 - 0.35, 0.05, D / 2 - 0.25, H + 0.031, 18, 4)
    box((0.9, 0.42, 0.006), (-1.4, -0.5, H + 0.032), plastic('#dfe5ec', 0.5, 0), 0.002, 1)


def server():
    """2U server: drive bays, honeycomb-style intake, handles, status strip."""
    W, H, D = 4.4, 1.3, 2.5
    y = -D / 2
    box((W, D, H), (0, 0, H / 2 + 0.03), metal('#aeb7c2', 0.36), 0.025)
    box((W, 0.09, H), (0, y - 0.03, H / 2 + 0.03), paint('#262d36', 0.45, 0.3), 0.02)
    f = y - 0.078
    rack_ears(W / 2, H + 0.03, y)
    bays, bw = 8, 0.44
    x0 = -W / 2 + 0.52
    for i in range(bays):
        x = x0 + i * bw
        box((bw * 0.88, 0.07, H * 0.8), (x, f - 0.01, H / 2 + 0.03), paint('#4a5563', 0.38, 0.4), 0.02)
        for k in range(5):
            box((bw * 0.54, 0.012, 0.055), (x, f - 0.047, 0.47 + k * 0.115), cavity(), 0.004, 1)
        box((bw * 0.56, 0.05, 0.16), (x, f - 0.055, 0.28), metal('#cdd4dc', 0.25), 0.01)
        led(x - 0.08, 1.1, f - 0.045, '#3df58b', 0.034)
        led(x + 0.08, 1.1, f - 0.045, '#4aa8ff' if i % 3 else '#3df58b', 0.034)
    for s in (-1, 1):
        tube([(s * (W / 2 - 0.13), f, 0.24), (s * (W / 2 - 0.13), f - 0.2, 0.34), (s * (W / 2 - 0.13), f - 0.2, 1.02), (s * (W / 2 - 0.13), f, 1.12)], 0.045, metal('#d5dbe2', 0.22))
    box((0.13, 0.02, 0.6), (W / 2 - 0.36, f, 0.68), glow('#2f8cff', 2.5), 0.01)
    box((W - 0.1, 0.03, 0.004), (0, y + 0.75, H + 0.034), cavity(), 0)
    top_vents(-W / 2 + 0.3, W / 2 - 0.3, 0.55, D / 2 - 0.15, H + 0.031, 18, 4)
    box((1.3, 0.8, 0.006), (1.1, 0.0, H + 0.032), plastic('#e8edf3', 0.5, 0), 0.002, 1)
    for k in range(5):
        box((0.9 - (k % 3) * 0.2, 0.035, 0.004), (1.05, 0.24 - k * 0.12, H + 0.037), paint('#64748b'), 0)


MODELS = {'switch': switch, 'server': server}
