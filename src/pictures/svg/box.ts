/** The box round a path, exactly: gradients and clips are often given in parts of it. Pure. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/iy;
const GAP = /[\s,]*/y;
const COUNT: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

/** Null for a path that draws nothing. Like a browser, it stops at the first mistake. */
export function pathBox(d: string): Box | null {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const see = (x: number, y: number) => {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  };
  let [x, y, sx, sy] = [0, 0, 0, 0];
  /** The last control point, for the smooth curves, and which kind it was. */
  let [cx, cy, was] = [0, 0, ''];
  let at = 0;
  const gap = () => {
    GAP.lastIndex = at;
    GAP.exec(d);
    at = GAP.lastIndex;
  };
  const number = (flag: boolean): number => {
    gap();
    if (flag) return d[at] === '0' || d[at] === '1' ? Number(d[at++]) : NaN;
    NUMBER.lastIndex = at;
    const m = NUMBER.exec(d);
    if (!m) return NaN;
    at = NUMBER.lastIndex;
    return Number(m[0]);
  };
  const cubic = (p: number[], put: (v: number) => void) => {
    const [a, b, c, e] = p as [number, number, number, number];
    // Where the slope is nought.
    const [q2, q1, q0] = [-a + 3 * b - 3 * c + e, 2 * (a - 2 * b + c), b - a];
    const roots = Math.abs(q2) < 1e-12 ? (q1 ? [-q0 / q1] : []) : [1, -1].map((s) => (-q1 + s * Math.sqrt(q1 * q1 - 4 * q2 * q0)) / (2 * q2));
    for (const t of roots) if (t > 0 && t < 1) put((1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * e);
  };
  const curve = (ax: number, ay: number, bx: number, by: number, ex: number, ey: number) => {
    see(x, y);
    see(ex, ey);
    cubic([x, ax, bx, ex], (v) => see(v, y));
    cubic([y, ay, by, ey], (v) => see(x, v));
  };
  const arc = (rx: number, ry: number, turn: number, large: number, sweep: number, ex: number, ey: number) => {
    see(x, y);
    see(ex, ey);
    [rx, ry] = [Math.abs(rx), Math.abs(ry)];
    if (!rx || !ry || (x === ex && y === ey)) return;
    const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
    const [dx, dy] = [(x - ex) / 2, (y - ey) / 2];
    const [px, py] = [cos * dx + sin * dy, -sin * dx + cos * dy];
    const grow = Math.max(1, Math.sqrt((px / rx) ** 2 + (py / ry) ** 2));
    rx *= grow;
    ry *= grow;
    const k = Math.sqrt(Math.max(0, ((rx * ry) ** 2 - (rx * py) ** 2 - (ry * px) ** 2) / ((rx * py) ** 2 + (ry * px) ** 2))) * (large === sweep ? -1 : 1);
    const [mx, my] = [(k * rx * py) / ry, (-k * ry * px) / rx];
    const [ox, oy] = [cos * mx - sin * my + (x + ex) / 2, sin * mx + cos * my + (y + ey) / 2];
    const from = Math.atan2((py - my) / ry, (px - mx) / rx);
    let by = Math.atan2((-py - my) / ry, (-px - mx) / rx) - from;
    if (sweep && by < 0) by += 2 * Math.PI;
    if (!sweep && by > 0) by -= 2 * Math.PI;
    const extremes = [Math.atan2(-ry * sin, rx * cos), Math.atan2(ry * cos, rx * sin)];
    for (const e of extremes)
      for (const t of [e, e + Math.PI]) {
        const turnTo = ((((t - from) * Math.sign(by || 1)) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        if (turnTo <= Math.abs(by)) see(ox + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, oy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos);
      }
  };

  for (;;) {
    gap();
    const letter = d[at];
    if (letter === undefined || !(letter.toLowerCase() in COUNT)) break;
    at++;
    const kind = letter.toLowerCase();
    const rel = letter === kind;
    if (kind === 'z') {
      [x, y, was] = [sx, sy, ''];
      continue;
    }
    for (let first = true; ; first = false) {
      const back = at;
      const v: number[] = [];
      for (let i = 0; i < COUNT[kind]!; i++) v.push(number(kind === 'a' && (i === 3 || i === 4)));
      if (v.some((n) => !Number.isFinite(n))) {
        at = back;
        if (first) return x1 < x0 ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
        break;
      }
      const [ox, oy] = rel ? [x, y] : [0, 0];
      const n = v.length;
      const [ex, ey] = kind === 'h' ? [v[0]! + ox, y] : kind === 'v' ? [x, v[0]! + oy] : [v[n - 2]! + ox, v[n - 1]! + oy];
      const mirror = (kinds: string): [number, number] => (kinds.includes(was) && was ? [2 * x - cx, 2 * y - cy] : [x, y]);
      let ctrl: [number, number] = [ex, ey];
      if (kind === 'm' && first) [sx, sy] = [ex, ey];
      else if (kind === 'c' || kind === 's') {
        const a: [number, number] = kind === 'c' ? [v[0]! + ox, v[1]! + oy] : mirror('cs');
        ctrl = [v[n - 4]! + ox, v[n - 3]! + oy];
        curve(...a, ...ctrl, ex, ey);
      } else if (kind === 'q' || kind === 't') {
        ctrl = kind === 'q' ? [v[0]! + ox, v[1]! + oy] : mirror('qt');
        curve(x + (2 / 3) * (ctrl[0] - x), y + (2 / 3) * (ctrl[1] - y), ex + (2 / 3) * (ctrl[0] - ex), ey + (2 / 3) * (ctrl[1] - ey), ex, ey);
      } else if (kind === 'a') arc(v[0]!, v[1]!, v[2]!, v[3]!, v[4]!, ex, ey);
      else {
        see(x, y);
        see(ex, ey);
      }
      [x, y, cx, cy, was] = [ex, ey, ctrl[0], ctrl[1], kind];
    }
  }
  return x1 < x0 ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
