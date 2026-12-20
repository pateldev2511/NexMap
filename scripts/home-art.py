#!/usr/bin/env python3
"""Draw the home screen's artwork in VectorCraft, from scratch (src/assets/home/).

Nothing here is traced or imported. This script tells VectorCraft what to draw,
shape by shape, and VectorCraft saves the result:

  faceplate-*.svg   the fronts of a switch, router, firewall, patch panel and server
  sheet-frame.svg   an engineering drawing sheet: borders, zone marks, empty title block
  pen-*.svg         five red-pen marks, drawn with the Blob Brush and "pen pressure"

It also rewrites src/ui/home/art/penMarks.ts from the pen marks.

1. Make a token (VectorCraft 0.26+ refuses control connections without one) and
   start VectorCraft with its local control server, allowed to read the repo and
   write only where the outputs go:

     python3 -c "import secrets; print(secrets.token_hex(32))" > "$TMPDIR/vc-token"
     open -a VectorCraft --args --control 7979 --control-token-file "$TMPDIR/vc-token" \\
       --automation-read-root "$PWD" --automation-write-root "$PWD/src/assets/home"

2. From the repo root:

     VECTORCRAFT_CONTROL_TOKEN_FILE="$TMPDIR/vc-token" python3 scripts/home-art.py

   Add --preview DIR to also render each finished SVG to a PNG in DIR, to look at
   (DIR must be given to VectorCraft as a read root and a write root as well).

3. Quit VectorCraft when you are done.

The control server listens on 127.0.0.1 only. Nothing here touches the network.
The pen marks use a fixed random seed, so every run draws the same marks.

VectorCraft cheat-sheet (what this script relies on; `vectorcraft-cli commands`
inside the app bundle prints the full catalogue with every parameter):

  first line on a connection   {"id":0,"method":"auth","params":{"token":"<64 hex>"}}
  engine.execute {command, params}, with these commands:
    file.closeAll {}
    file.new {name, width, height, units:"Pixels", colorMode:"rgb"}
    shape.rectangle {x, y, width, height, radius?}            -> {id}
    shape.ellipse {x, y, width, height}  (x, y: top-left)     -> {id}
    path.create {d: "SVG path data"} or {anchors:[{x,y,in?,out?}], closed?}  -> {id}
    path.blob {points:[[x,y,pressure]], size, sizeMode:"pressure",
               sizeVariation, fidelity}   a filled brush stroke; strokes of one
               colour that touch merge into a single path          -> {id}
    paint.setFill / paint.setStroke {id, color:"#rrggbb" | none:true, objectOnly:true}
    stroke.set {id, weight, cap, join, dash:[on, off]}
    text.create {x, y, text, size, font, style, color, justify}    -> {id}
    select.set {ids}, type.createOutlines {}, object.compoundPath.make {ids}
    document.inspect {}   the layer tree, with ids, kinds and bounds
  app.open {path}
  app.save {path, svg:{decimals, outlineText, styling:"presentation"}}   (runs in the background)
  app.export {path, format:"png", width, background}                    (runs in the background)

  New shapes take the current default paint (white fill, black stroke), so both
  are always set. Later shapes sit on top of earlier ones.
"""
import json
import math
import os
import random
import re
import socket
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src" / "assets" / "home"
PEN_TS = ROOT / "src" / "ui" / "home" / "art" / "penMarks.ts"
PORT = 7979
SVG_NS = "http://www.w3.org/2000/svg"

# The palette: graphite gear, NexMap blue and cyan accents, green and amber link lights.
BODY, EAR, PANEL = "#1b212b", "#252c38", "#161b23"
EDGE_LIGHT, EDGE_DARK, RIM = "#3b4452", "#0b0e13", "#2c3440"
METAL, HOLE, GOLD, UNLIT = "#3d4654", "#06080b", "#7d6a3a", "#2a323e"
BLUE, CYAN, GREEN, AMBER = "#4c8dff", "#2fe3f0", "#3ddc84", "#f5a524"
LABEL = "#d5dae2"


class VectorCraft:
    """A minimal client for VectorCraft's JSON-lines control protocol."""

    def __init__(self, port: int = PORT):
        try:
            self.sock = socket.create_connection(("127.0.0.1", port), timeout=120)
        except OSError:
            sys.exit(f"VectorCraft isn't listening on port {port}; start it as shown at the top of this file.")
        self.io = self.sock.makefile("rw", encoding="utf-8")
        self.next_id = 0
        self.call("auth", token=control_token())

    def call(self, method: str, **params):
        self.next_id += 1
        self.io.write(json.dumps({"id": self.next_id, "method": method, "params": params}) + "\n")
        self.io.flush()
        reply = json.loads(self.io.readline())
        if not reply.get("ok"):
            raise RuntimeError(f"{method} {params.get('command', '')}: {reply.get('error')}")
        return reply.get("result")

    def command(self, command: str, **params):
        return self.call("engine.execute", command=command, params=params)


def control_token() -> str:
    """The token VectorCraft was started with; it is never printed or stored here."""
    token = os.environ.get("VECTORCRAFT_CONTROL_TOKEN", "")
    token_file = os.environ.get("VECTORCRAFT_CONTROL_TOKEN_FILE")
    if not token and token_file:
        token = Path(token_file).read_text().strip()
    if not token:
        sys.exit("Set VECTORCRAFT_CONTROL_TOKEN_FILE to the token file VectorCraft was started with "
                 "(see the top of this file).")
    return token


def wait_for(path: Path, since: float):
    """Saves and exports run in the background; wait until the file has been rewritten."""
    for _ in range(300):
        if path.exists() and path.stat().st_mtime >= since - 1 and path.stat().st_size > 0:
            size = path.stat().st_size
            time.sleep(0.15)
            if path.stat().st_size == size:
                return
        time.sleep(0.1)
    sys.exit(f"Timed out waiting for {path}")


def num(value: float) -> str:
    return f"{round(value, 2):g}"


def box(x, y, w, h) -> str:
    return f"M{num(x)} {num(y)} L{num(x + w)} {num(y)} L{num(x + w)} {num(y + h)} L{num(x)} {num(y + h)} Z"


def lines(segments) -> str:
    return " ".join(f"M{num(x1)} {num(y1)} L{num(x2)} {num(y2)}" for x1, y1, x2, y2 in segments)


class Drawing:
    """One new VectorCraft document, and the few drawing moves the artwork needs."""

    def __init__(self, vc: VectorCraft, name: str, width: int, height: int):
        self.vc, self.name, self.width, self.height = vc, name, width, height
        vc.command("file.closeAll")
        vc.command("file.new", name=name, width=width, height=height, units="Pixels", colorMode="rgb")

    def paint(self, obj, fill=None, stroke=None, weight=1.0, cap="butt", join="miter", dash=None):
        vc = self.vc
        vc.command("paint.setFill", id=obj, objectOnly=True, **({"color": fill} if fill else {"none": True}))
        vc.command("paint.setStroke", id=obj, objectOnly=True, **({"color": stroke} if stroke else {"none": True}))
        if stroke:
            vc.command("stroke.set", id=obj, weight=weight, cap=cap, join=join, dash=dash)
        return obj

    def rect(self, x, y, w, h, fill=None, radius=0, **look):
        params = {"x": x, "y": y, "width": w, "height": h}
        if radius:
            params["radius"] = radius
        return self.paint(self.vc.command("shape.rectangle", **params)["id"], fill, **look)

    def ellipse(self, cx, cy, rx, ry, fill=None, **look):
        obj = self.vc.command("shape.ellipse", x=cx - rx, y=cy - ry, width=2 * rx, height=2 * ry)["id"]
        return self.paint(obj, fill, **look)

    def path(self, d, fill=None, **look):
        return self.paint(self.vc.command("path.create", d=d)["id"], fill, **look)

    def boxes(self, rects, fill):
        """Many plain rectangles of one colour, as a single path."""
        return self.path(" ".join(box(*r) for r in rects), fill)

    def save(self, path: Path):
        start = time.time()
        self.vc.call("app.save", path=str(path), svg={"decimals": 2, "outlineText": True, "styling": "presentation"})
        wait_for(path, start)
        tidy(path)
        print(f"  {path.relative_to(ROOT)}  {path.stat().st_size} bytes")


# ── Tidying what VectorCraft saved ──────────────────────────────────────────────────────
# VectorCraft's SVG is correct but roomy. This keeps every shape exactly as drawn (path
# numbers are handled as whole hundredths, so nothing is rounded twice) and only drops
# the wrapping: the XML header, the title, the layer group, spaces, and long-hand numbers.

def short_number(hundredths: int) -> str:
    sign = "-" if hundredths < 0 else ""
    whole, frac = divmod(abs(hundredths), 100)
    text = f"{whole}.{frac:02d}".rstrip("0").rstrip(".")
    if text.startswith("0."):
        text = text[1:]
    return sign + (text or "0")


def short_path(d: str) -> str:
    """Rewrite absolute M/L/C/Z path data as compact relative data; leave anything else alone."""
    tokens = re.findall(r"[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?", d)
    if any(t.isalpha() and t not in "MLCZ" for t in tokens):
        return re.sub(r"\s+", " ", d).strip()
    out, i, cx, cy, sx, sy = [], 0, 0, 0, 0, 0
    command = ""
    previous = [""]   # the number written last, to know when the next needs no space before it

    def emit(letter, values):
        text = letter if not (out and out[-1][0] == letter and letter not in "mM") else ""
        for k, v in enumerate(values):
            s = short_number(v)
            glued = s.startswith("-") or (k == 0 and text) or (s.startswith(".") and "." in previous[0])
            text += s if glued else " " + s
            previous[0] = s
        out.append((letter, text))

    while i < len(tokens):
        if tokens[i].isalpha():
            command = tokens[i]
            i += 1
            if command == "Z":
                out.append(("z", "z"))
                cx, cy = sx, sy
                continue
        take = {"M": 2, "L": 2, "C": 6}[command]
        v = [round(float(t) * 100) for t in tokens[i:i + take]]
        i += take
        if command == "M":
            out.append(("M", "M" + short_number(v[0]) + ("" if v[1] < 0 else " ") + short_number(v[1])))
            cx, cy = sx, sy = v
            command = "L"
        elif command == "L":
            dx, dy = v[0] - cx, v[1] - cy
            if dy == 0:
                emit("h", [dx])
            elif dx == 0:
                emit("v", [dy])
            else:
                emit("l", [dx, dy])
            cx, cy = v
        else:
            emit("c", [v[0] - cx, v[1] - cy, v[2] - cx, v[3] - cy, v[4] - cx, v[5] - cy])
            cx, cy = v[4], v[5]
    return "".join(text for _, text in out)


def tidy(path: Path):
    ET.register_namespace("", SVG_NS)
    root = ET.parse(path).getroot()
    tag = lambda name: f"{{{SVG_NS}}}{name}"

    def flatten(parent):
        """Lift the children of plain groups (layers, outlined glyph groups) into their parent."""
        kids = []
        for child in list(parent):
            flatten(child)
            if child.tag == tag("title"):
                continue
            if child.tag == tag("g") and not (set(child.attrib) - {"id", "data-name"}):
                kids.extend(list(child))
            else:
                kids.append(child)
        for child in list(parent):
            parent.remove(child)
        parent.extend(kids)

    flatten(root)
    for el in root.iter():
        el.text = el.tail = None
        for key in ("id", "data-name"):
            el.attrib.pop(key, None)
        if el.get("stroke") in (None, "none"):
            for key in [k for k in el.attrib if k.startswith("stroke")]:
                del el.attrib[key]
        plain = el.tag in (tag("rect"), tag("circle"), tag("ellipse"), tag("line"))   # no corner sharp enough to matter
        if "stroke-miterlimit" in el.attrib and (plain or el.get("stroke-linejoin", "miter") != "miter"):
            del el.attrib["stroke-miterlimit"]
        for key, value in list(el.attrib.items()):
            if key == "d":
                el.set(key, short_path(value))
            elif re.fullmatch(r"#([0-9a-f])\1([0-9a-f])\2([0-9a-f])\3", value):
                el.set(key, "#" + value[1] + value[3] + value[5])
            elif re.fullmatch(r"-?\d+\.\d+", value):
                el.set(key, f"{float(value):g}")
    path.write_text(ET.tostring(root, encoding="unicode") + "\n")


# ── Hardware faceplates ─────────────────────────────────────────────────────────────────

def chassis(art: Drawing, screws):
    """The body every unit shares: plate, rack ears with slotted screw holes, recessed panel."""
    w, h = art.width, art.height
    art.rect(0, 0, w, h, BODY)
    art.boxes([(0, 0, 26, h), (w - 26, 0, 26, h)], EAR)
    art.boxes([(0, 0, w, 1.5), (27, 0, 1, h), (w - 26, 0, 1, h)], EDGE_LIGHT)
    art.boxes([(0, h - 2, w, 2), (26, 0, 1, h), (w - 27, 0, 1, h)], EDGE_DARK)
    slots = lines([(x, y, x + 4, y) for y in screws for x in (11, w - 15)])   # slotted screw holes:
    art.path(slots, None, stroke="#55606f", weight=10, cap="round")            # a rim,
    art.path(slots, None, stroke=HOLE, weight=8, cap="round")                  # and the hole in it
    art.rect(33, 6, w - 66, h - 12, PANEL, radius=2, stroke=RIM, weight=1)


def jack(x, y, w, h, tab_up=True):
    """The outline of an RJ45 opening: a box with the latch notch on one side."""
    t, n = round(w * 0.25, 2), min(3.0, h * 0.2)
    if tab_up:
        pts = [(x, y + n), (x + t, y + n), (x + t, y), (x + w - t, y), (x + w - t, y + n), (x + w, y + n),
               (x + w, y + h), (x, y + h)]
    else:
        pts = [(x, y), (x + w, y), (x + w, y + h - n), (x + w - t, y + h - n), (x + w - t, y + h),
               (x + t, y + h), (x + t, y + h - n), (x, y + h - n)]
    return "M" + " L".join(f"{num(px)} {num(py)}" for px, py in pts) + " Z"


def jack_row(art: Drawing, xs, y, w, h, rng, tab_up=True, leds=True):
    """A row of RJ45 jacks with gold contacts and a green link / amber activity light each."""
    art.path(" ".join(jack(x, y, w, h, tab_up) for x in xs), HOLE)
    contact_y = y + h - 3.2 if tab_up else y + 1.7
    art.boxes([(x + w * 0.22, contact_y, w * 0.56, 1.5) for x in xs], GOLD)
    if not leds:
        return
    led_y = y - 5 if tab_up else y + h + 2.5
    lw = round(w * 0.3, 2)
    green, amber, unlit = [], [], []
    for x in xs:
        (green if rng.random() < 0.72 else unlit).append((x + 0.5, led_y, lw, 2.5))
        (amber if rng.random() < 0.4 else unlit).append((x + w - lw - 0.5, led_y, lw, 2.5))
    for rects, colour in ((unlit, UNLIT), (green, GREEN), (amber, AMBER)):
        if rects:
            art.boxes(rects, colour)


def faceplate_switch(vc):
    art = Drawing(vc, "faceplate-switch", 480, 88)
    rng = random.Random(24)
    chassis(art, (22, 66))
    art.rect(40, 11, 78, 2.5, BLUE)
    art.rect(120, 11, 9, 2.5, CYAN)
    # status lights: power, system, fan, alarm
    art.rect(38, 23, 14, 44, HOLE, radius=2)
    art.boxes([(41.5, 28, 7, 3.5), (41.5, 37, 7, 3.5)], GREEN)
    art.boxes([(41.5, 46, 7, 3.5)], AMBER)
    art.boxes([(41.5, 55, 7, 3.5)], UNLIT)
    for x0 in (64, 204):
        xs = [x0 + 21 * i for i in range(6)]
        art.rect(x0 - 4, 18, 131, 54, METAL, radius=2, stroke=EDGE_DARK, weight=1)
        jack_row(art, xs, 28, 17, 15, rng, tab_up=True)
        jack_row(art, xs, 47, 17, 15, rng, tab_up=False)
    # two SFP cages with a light above and a blue pull-tab line below
    for i, x in enumerate((348, 388)):
        art.rect(x, 31, 34, 17, "#59636f", radius=1, stroke=EDGE_DARK, weight=1)
        art.rect(x + 2.5, 33.5, 29, 12, HOLE)
        art.rect(x + 9, 42.5, 16, 3, METAL)
        art.rect(x + 13, 24, 8, 2.5, CYAN if i == 0 else UNLIT)
        art.rect(x, 53, 34, 2, BLUE)
    art.ellipse(437, 44, 2.6, 2.6, HOLE, stroke="#55606f", weight=0.8)
    return art


def faceplate_router(vc):
    art = Drawing(vc, "faceplate-router", 480, 88)
    rng = random.Random(7)
    chassis(art, (22, 66))
    art.rect(40, 11, 46, 2.5, BLUE)
    # display window with a throughput graph
    art.rect(40, 21, 88, 48, RIM, radius=3, stroke=EDGE_DARK, weight=1)
    art.rect(43.5, 24.5, 81, 41, "#04070b", radius=1.5)
    art.boxes([(48, 34, 72, 0.7), (48, 45, 72, 0.7), (48, 56, 72, 0.7)], "#12262e")
    art.path("M48 54 L55 49 L61 52 L68 40 L75 46 L82 32 L90 43 L97 37 L104 46 L111 34 L119 39",
             None, stroke=CYAN, weight=2, cap="round", join="round")
    art.ellipse(119, 39, 2.4, 2.4, CYAN)
    art.ellipse(136, 30, 2.2, 2.2, GREEN)
    # WAN pair, set apart in a blue surround
    art.rect(145, 22, 61, 46, "#10151c", radius=3, stroke=BLUE, weight=1.5)
    jack_row(art, (150, 178), 38, 23, 21, rng)
    # four LAN ports
    art.rect(220, 22, 117, 46, METAL, radius=2, stroke=EDGE_DARK, weight=1)
    jack_row(art, [225 + 28 * i for i in range(4)], 38, 23, 21, rng)
    # console port, in the light blue that console ports wear
    art.rect(350, 27, 27, 36, "#10151c", radius=3, stroke=CYAN, weight=1.5)
    jack_row(art, (355,), 38, 17, 17, rng, leds=False)
    # slanted vents
    art.path(lines([(x, 64, x + 7, 24) for x in range(390, 438, 7)]), None, stroke=HOLE, weight=3, cap="round")
    return art


def hatch(x, y, w, h, gap):
    """45° lines across a box, cut to its edges."""
    segments = []
    c = gap
    while c < w + h:
        x1, y1 = (x + c, y) if c <= w else (x + w, y + c - w)
        x2, y2 = (x, y + c) if c <= h else (x + c - h, y + h)
        segments.append((x1, y1, x2, y2))
        c += gap
    return lines(segments)


def faceplate_firewall(vc):
    art = Drawing(vc, "faceplate-firewall", 480, 88)
    rng = random.Random(3)
    chassis(art, (22, 66))
    art.rect(40, 11, 78, 2.5, AMBER)
    # hatched hazard panel with a shield
    art.rect(40, 20, 90, 50, "#12161d", radius=2, stroke=RIM, weight=1)
    art.path(hatch(42, 22, 86, 46, 8), None, stroke="#7a5516", weight=2)
    art.path("M85 26 L101 31 L101 44 C101 53 94.5 60 85 65 C75.5 60 69 53 69 44 L69 31 Z",
             BODY, stroke=AMBER, weight=2, join="round")
    art.path("M78 44 L83.5 50 L93 38", None, stroke=AMBER, weight=2.4, cap="round", join="round")
    # eight ports in two groups of four
    art.rect(146, 22, 232, 46, METAL, radius=2, stroke=EDGE_DARK, weight=1)
    jack_row(art, [151 + 28 * i + (5 if i > 3 else 0) for i in range(8)], 38, 23, 21, rng)
    # ring status light
    art.ellipse(408, 45, 14, 14, RIM, stroke=EDGE_DARK, weight=1)
    art.ellipse(408, 45, 8.5, 8.5, HOLE, stroke=GREEN, weight=3.2)
    art.boxes([(431, 36, 8, 3)], AMBER)
    art.boxes([(431, 44, 8, 3)], GREEN)
    art.boxes([(431, 52, 8, 3)], UNLIT)
    return art


def faceplate_patch(vc):
    art = Drawing(vc, "faceplate-patch", 480, 88)
    chassis(art, (22, 66))
    art.rect(40, 11, 46, 2.5, BLUE)
    xs = [39 + 16 * i + 6.5 * (i // 6) for i in range(24)]
    art.boxes([(x, 22, 13, 7) for x in xs], LABEL)                 # blank label strips
    art.boxes([(x - 0.5, 34, 14, 19) for x in xs], METAL)          # keystone frames
    art.path(" ".join(jack(x + 1.5, 37, 10, 12, tab_up=False) for x in xs), HOLE)
    art.boxes([(x + 3.5, 38.5, 6, 1.3) for x in xs], GOLD)
    art.boxes([(xs[g * 6], 58, xs[g * 6 + 5] + 13 - xs[g * 6], 1.5) for g in range(4)], EDGE_LIGHT)
    art.boxes([(xs[g * 6], 64, 22, 4) for g in range(4)], RIM)     # group number plates
    return art


def faceplate_server(vc):
    art = Drawing(vc, "faceplate-server", 480, 176)
    chassis(art, (22, 66, 110, 154))
    bays = [(40 + 87 * col, 13 + 76 * row) for row in range(2) for col in range(4)]
    art.path(" ".join(box(x, y, 83, 72) for x, y in bays), "#222934", stroke=EDGE_LIGHT, weight=1)
    art.path(" ".join(box(x + 19, y + 6, 58, 47) for x, y in bays), "#0c1015")                # mesh recess
    art.path(lines([(x + 21, y + 10.5 + 6.5 * i, x + 75, y + 10.5 + 6.5 * i) for x, y in bays for i in range(7)]),
             None, stroke="#313a47", weight=3, dash=[3, 2.4])                                 # mesh holes
    art.path(" ".join(box(x + 4, y + 6, 11, 60) for x, y in bays), EDGE_LIGHT, stroke=EDGE_DARK, weight=0.8,
             join="round")                                                                    # handles
    art.boxes([(x + 6.5, y + 10, 6, 34) for x, y in bays], "#252c38")                         # finger grip
    art.boxes([(x + 6, y + 50, 7, 11) for x, y in bays], BLUE)                                # release latch
    art.boxes([(x + 19, y + 58, 30, 6) for x, y in bays], "#8d96a4")                          # label
    art.boxes([(x + 68, y + 59, 8, 4) for i, (x, y) in enumerate(bays) if i != 5], GREEN)
    art.boxes([(bays[5][0] + 68, bays[5][1] + 59, 8, 4)], AMBER)                              # one bay needs attention
    art.boxes([(x + 57, y + 59, 8, 4) for x, y in bays], UNLIT)
    # control column: power button, status lights, vent mesh
    art.ellipse(418, 33, 13, 13, "#10151c", stroke=CYAN, weight=1.8)
    art.ellipse(418, 34, 5.5, 5.5, None, stroke=CYAN, weight=1.6)
    art.rect(415.5, 26, 5, 6, "#10151c")
    art.path("M418 26.5 L418 33.5", None, stroke=CYAN, weight=1.6, cap="round")
    art.boxes([(401, 55, 9, 3.5)], GREEN)
    art.boxes([(414, 55, 9, 3.5)], BLUE)
    art.boxes([(427, 55, 9, 3.5)], UNLIT)
    art.rect(397, 68, 42, 96, "#0c1015", radius=2, stroke=RIM, weight=1)
    art.path(lines([(402 + 5.33 * i, 73, 402 + 5.33 * i, 160) for i in range(7)]),
             None, stroke="#313a47", weight=3, dash=[3, 2.4])
    return art


# ── Drawing sheet frame ─────────────────────────────────────────────────────────────────

# The title block's cells, [x, y, width, height] in the sheet's 1600 × 1000 units.
TITLE_BLOCK = {
    "title": (1040, 810, 520, 60),
    "row1": ((1040, 870, 180, 45), (1220, 870, 170, 45), (1390, 870, 170, 45)),
    "row2": ((1040, 915, 260, 45), (1300, 915, 260, 45)),
}


def sheet_frame(vc):
    art = Drawing(vc, "sheet-frame", 1600, 1000)
    black = "#000000"
    art.rect(20, 20, 1560, 960, None, stroke=black, weight=1)       # trim border
    art.rect(40, 40, 1520, 920, None, stroke=black, weight=2.5)     # drawing border
    cols = [40 + 190 * i for i in range(9)]                          # zones 1–8
    rows = [40 + 230 * i for i in range(5)]                          # zones A–D
    ticks = [(x, y, x, y + 20) for x in cols[1:-1] for y in (20, 960)]
    ticks += [(x, y, x + 20, y) for y in rows[1:-1] for x in (20, 1560)]
    art.path(lines(ticks), None, stroke=black, weight=1)
    # centring marks: they start outside the trim border and reach into the drawing
    art.path(lines([(800, 8, 800, 58), (800, 942, 800, 992), (8, 500, 58, 500), (1542, 500, 1592, 500)]),
             None, stroke=black, weight=2)
    # title block: its right and bottom sides are the drawing border
    art.path(lines([(1040, 960, 1040, 810), (1040, 810, 1560, 810)]), None, stroke=black, weight=2.5)
    art.path(lines([(1040, 870, 1560, 870), (1040, 915, 1560, 915), (1220, 870, 1220, 915),
                    (1390, 870, 1390, 915), (1300, 915, 1300, 960)]), None, stroke=black, weight=1)
    # zone labels, set in Inter and turned into outlines
    labels = []
    for i in range(8):
        for y in (34.5, 974.5):
            labels.append((cols[i] + 95, y, str(i + 1)))
    for i in range(4):
        for x in (30, 1570):
            labels.append((x, rows[i] + 119.5, "ABCD"[i]))
    ids = []
    for x, y, text in labels:
        made = vc.command("text.create", x=x, y=y, text=text, size=13, font="Inter", style="Medium",
                          color=black, justify="center")
        if made.get("warning"):
            sys.exit(f"VectorCraft could not set the zone labels in Inter Medium: {made['warning']}")
        ids.append(made["id"])
    vc.command("select.set", ids=ids)
    glyphs = vc.command("type.createOutlines")["ids"]
    slim = vc.command("object.path.simplify", tolerance=0.04)   # font outlines carry far more points than 13 px needs
    print(f"  zone labels: {slim.get('before')} anchor points simplified to {slim.get('after')}")
    try:   # one compound path for all the labels keeps the file small; separate glyphs are fine too
        vc.command("object.compoundPath.make", ids=glyphs)
    except RuntimeError as error:
        print(f"  (labels left as separate glyphs: {error})")
    vc.command("select.none")
    return art


# ── Red-pen marks ───────────────────────────────────────────────────────────────────────
# Each mark is the path a hand would take (a few points, a smooth curve through them, a
# little wobble) with a pen pressure at every step: a dab where the pen lands, lighter
# through the fast middle, a thin flick where it lifts. VectorCraft's Blob Brush turns
# that into one filled outline.

def wobble(rng, size, octaves=3):
    waves = [(rng.uniform(0.7, 1.5) * (i + 1), rng.uniform(0, math.tau), size / (i + 1)) for i in range(octaves)]
    return lambda t: sum(a * math.sin(math.tau * f * t + p) for f, p, a in waves)


def curve_through(points, steps):
    """A smooth (Catmull-Rom) curve through the points."""
    p = [points[0]] + list(points) + [points[-1]]
    spans = len(points) - 1
    out = []
    for i in range(steps + 1):
        u = i / steps * spans
        k = min(int(u), spans - 1)
        f = u - k
        a, b, c, d = p[k], p[k + 1], p[k + 2], p[k + 3]
        out.append(tuple(0.5 * (2 * b[j] + (c[j] - a[j]) * f + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * f * f
                                + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * f ** 3) for j in (0, 1)))
    return out


def pressure(t, land=0.06, flick=0.16, base=0.55, swing=0.2, phase=0.0):
    p = base + swing * math.sin(math.tau * (0.8 * t + phase))
    if t < land:
        p = max(p, 0.95 - (0.95 - p) * (t / land))
    if t > 1 - flick:
        p *= max(0.06, ((1 - t) / flick) ** 0.8)
    return max(0.04, min(1.0, p))


def hand(points, rng, steps=60, shake=1.0, **press):
    nx, ny, phase = wobble(rng, shake), wobble(rng, shake), rng.random()
    return [[round(x + nx(i / steps), 2), round(y + ny(i / steps), 2), round(pressure(i / steps, phase=phase, **press), 3)]
            for i, (x, y) in enumerate(curve_through(points, steps))]


def pen_circle(rng):
    """A loose loop: the pen comes in from outside, goes round, and overshoots past its start."""
    steps, start, sweep, tilt = 110, math.radians(-58), math.radians(-402), math.radians(-6)
    nx, ny, nr = wobble(rng, 2.0), wobble(rng, 1.8), wobble(rng, 0.03, 2)
    points = []
    for i in range(steps + 1):
        t = i / steps
        a = start + sweep * t
        r = 0.97 + nr(t) + 0.035 * math.cos(2 * a + 0.9) + 0.03 * math.cos(3 * a - 0.5)
        r += 0.15 * max(0.0, 1 - t / 0.09) ** 1.5
        r += 0.20 * max(0.0, (t - 0.87) / 0.13) ** 1.3
        x, y = 98 * r * math.cos(a), 50 * r * math.sin(a)
        points.append([round(120 + x * math.cos(tilt) - y * math.sin(tilt) + nx(t), 2),
                       round(72 + x * math.sin(tilt) + y * math.cos(tilt) + ny(t), 2),
                       round(pressure(t, land=0.05, flick=0.12, base=0.5, swing=0.22, phase=0.1), 3)])
    return [points]


def pen_arrow(rng):
    return [hand([(9, 76), (48, 68), (100, 50), (150, 33), (186, 22)], rng, 50, 1.1, flick=0.08, base=0.6),
            hand([(190, 22), (180, 18), (166, 12), (153, 8)], rng, 24, 0.5, land=0.02, flick=0.4, base=0.66, swing=0.08),
            hand([(189, 21), (184, 30), (175, 42), (167, 52)], rng, 24, 0.5, land=0.02, flick=0.4, base=0.66, swing=0.08)]


def pen_underline(rng):
    return [hand([(7, 10), (70, 7), (150, 9), (230, 6), (291, 8), (295, 12), (288, 15.5), (220, 17),
                  (140, 19.5), (70, 18.5), (24, 21)], rng, 90, 0.8, flick=0.1, base=0.55, swing=0.15)]


def pen_cross(rng):
    return [hand([(13, 11), (30, 27), (50, 50), (68, 69)], rng, 30, 0.9, flick=0.22, base=0.62),
            hand([(67, 9), (50, 30), (30, 52), (11, 71)], rng, 30, 0.9, flick=0.22, base=0.62)]


def pen_tick(rng):
    return [hand([(9, 41), (17, 50), (27, 67), (33, 60), (48, 36), (72, 8)], rng, 44, 0.7,
                 land=0.1, flick=0.3, base=0.62, swing=0.12)]


PEN_MARKS = {  # name: (width, height, strokes, brush size, size change with pressure, seed)
    "circle": (240, 140, pen_circle, 3.4, 2.2, 11),
    "arrow": (200, 90, pen_arrow, 3.4, 2.2, 5),
    "underline": (300, 28, pen_underline, 2.8, 1.8, 3),
    "cross": (80, 80, pen_cross, 4.2, 2.6, 8),
    "tick": (80, 80, pen_tick, 4.2, 2.6, 2),
}


def pen_mark(vc, name):
    width, height, strokes, size, change, seed = PEN_MARKS[name]
    art = Drawing(vc, f"pen-{name}", width, height)
    for points in strokes(random.Random(seed)):
        vc.command("path.blob", points=points, size=size, sizeMode="pressure", sizeVariation=change, fidelity=0.5)
    if len(vc.command("document.inspect")["layers"][0]["children"]) > 1:   # strokes the brush left apart
        vc.command("select.all")
        vc.command("object.pathfinder.unite")
        vc.command("select.none")
    return art


def write_pen_marks_ts():
    """Copy each pen mark's viewBox and outline into the TypeScript the home screen imports."""
    rows = []
    for name in PEN_MARKS:
        root = ET.parse(OUT / f"pen-{name}.svg").getroot()
        paths = list(root.iter(f"{{{SVG_NS}}}path"))
        if not paths or len(list(root.iter())) != len(paths) + 1:
            sys.exit(f"pen-{name}.svg should hold only filled paths")
        if any(p.get("fill-rule") == "evenodd" for p in paths):
            sys.exit(f"pen-{name}.svg uses the even-odd fill rule, which penMarks.ts cannot carry")
        d = "".join(p.get("d") for p in paths)
        rows.append(f"  {name}: {{ viewBox: '{root.get('viewBox')}', d: '{d}' }},")
    PEN_TS.write_text(
        "/** Generated by scripts/home-art.py from src/assets/home/pen-*.svg (drawn in VectorCraft). Do not edit by hand. */\n"
        "export type PenMark = { viewBox: string; d: string };\n"
        "export const PEN_MARKS: Record<'circle' | 'arrow' | 'underline' | 'cross' | 'tick', PenMark> = {\n"
        + "\n".join(rows) + "\n};\n")
    print(f"  {PEN_TS.relative_to(ROOT)}")


def main():
    preview = None
    if "--preview" in sys.argv:
        preview = Path(sys.argv[sys.argv.index("--preview") + 1]).resolve()
    vc = VectorCraft()
    OUT.mkdir(parents=True, exist_ok=True)
    made = []
    for draw in (faceplate_switch, faceplate_router, faceplate_firewall, faceplate_patch, faceplate_server, sheet_frame):
        art = draw(vc)
        made.append((OUT / f"{art.name}.svg", art.width))
        art.save(made[-1][0])
    for name in PEN_MARKS:
        art = pen_mark(vc, name)
        made.append((OUT / f"{art.name}.svg", art.width))
        art.save(made[-1][0])
    write_pen_marks_ts()
    if preview:
        # Render the finished files, not the documents they were saved from.
        for path, width in made:
            vc.command("file.closeAll")
            vc.call("app.open", path=str(path))
            out = preview / (path.stem + ".png")
            start = time.time()
            vc.call("app.export", path=str(out), format="png", width=min(1920, max(960, width * 2)),
                    background="#ffffff" if path.stem.startswith(("pen", "sheet")) else "transparent")
            wait_for(out, start)
            print(f"  preview {out}")
    vc.command("file.closeAll")


if __name__ == "__main__":
    main()
