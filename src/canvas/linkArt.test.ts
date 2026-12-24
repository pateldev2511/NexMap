import { describe, expect, it } from 'vitest';
import { createDevice, createLink } from '@/model/schema';
import { vlanLooks } from '@/model/vlanLook';
import type { Device, Link, Vlan } from '@/model/types';
import { center } from './connector';
import { isoProjectPx } from './iso';
import { ISO_TILE } from './isoFloor';
import {
  alongLine,
  bundleArt,
  bundles,
  carriedVlans,
  overlaps,
  placeLabels,
  roundedPath,
  solidBoxes,
  type LabelBox,
  type LinkArtOptions,
} from './linkArt';

const L = 'layer';
const dev = (id: string, x: number, y: number, type: Device['type'] = 'switch') =>
  ({ ...createDevice(type, x, y, L, { name: id }), id });
const link = (id: string, a: Device, b: Device, over: Partial<Link> = {}): Link => ({ ...createLink(a.id, b.id, L, over), id });
const VLANS = [
  { id: 'v1', vlanId: 10, name: 'Users' },
  { id: 'v2', vlanId: 20, name: 'Voice' },
  { id: 'v3', vlanId: 30, name: 'Guest' },
] as Vlan[];

const options = (over: Partial<LinkArtOptions> = {}): LinkArtOptions => ({
  view: 'hero',
  project: (p) => p,
  nameBox: () => null,
  vlans: vlanLooks(VLANS, []),
  labels: true,
  interfaces: true,
  ...over,
});
const iso = options({ view: 'iso', project: (p) => isoProjectPx(p.x, p.y, 16, ISO_TILE) });
const draw = (links: Link[], a: Device, b: Device, o = options()) => bundleArt('k', links, a, b, o);
const words = (b: LabelBox) => b.rows.map((r) => r.runs.map((x) => x.text).join(' ')).join(' / ');
const labelsOf = (art: ReturnType<typeof draw>, o = options(), devices: Device[] = []) =>
  placeLabels([art], () => solidBoxes(devices, o)).get('k') ?? [];

const fw = dev('fw', 0, 0, 'firewall');
const right = dev('sw', 500, 0);
const below = dev('sw', 0, 400);
const askew = dev('sw', 420, 330);

describe('lanes', () => {
  it('a split connection has a line per VLAN, in the VLAN colours', () => {
    const art = draw([link('l', fw, right, { vlan: '10,20,30', splitVlans: true })], fw, right).links.get('l')!;
    expect(art.strands.map((s) => s.vlan?.id)).toEqual([10, 20, 30]);
    expect(new Set(art.strands.map((s) => s.vlan!.color)).size).toBe(3);
  });

  it('is one line without the switch, or with a single VLAN', () => {
    expect(draw([link('l', fw, right, { vlan: '10,20' })], fw, right).links.get('l')!.strands).toHaveLength(1);
    expect(draw([link('l', fw, right, { vlan: '10', splitVlans: true })], fw, right).links.get('l')!.strands).toHaveLength(1);
  });

  it('a connection drawn the other way keeps its own lane', () => {
    const art = draw([link('a', fw, right), link('b', right, fw)], fw, right);
    const [a, b] = ['a', 'b'].map((id) => alongLine(art.links.get(id)!.pts, 0.5).p);
    expect(Math.abs(a!.y - b!.y)).toBeGreaterThan(8);
    // …and still runs from its own source.
    expect(art.links.get('a')!.pts[0]!.x).toBeLessThan(100);
    expect(art.links.get('b')!.pts[0]!.x).toBeGreaterThan(400);
  });

  it.each([
    ['side by side', right, 'y'],
    ['one above the other', below, 'x'],
  ] as const)('lanes read in order: devices %s', (_n, b, axis) => {
    for (const [s, t] of [[fw, b], [b, fw]] as const) {
      const art = draw([link('l', s, t, { vlan: '10,20,30', splitVlans: true })], s, t).links.get('l')!;
      const at = art.strands.map((x) => alongLine(x.pts, 0.5).p[axis]);
      expect(at).toEqual([...at].sort((p, q) => p - q));
    }
  });

  it('lanes stay parallel and never cross, straight, elbowed or curved', () => {
    for (const routing of ['straight', 'orthogonal', 'curved'] as const) {
      const art = draw([link('l', fw, askew, { vlan: '10,20,30', splitVlans: true, routing })], fw, askew).links.get('l')!;
      for (const t of [0.35, 0.5, 0.65]) {
        const [p, q, r] = art.strands.map((s) => alongLine(s.pts, t).p);
        const d = (m: { x: number; y: number }, n: { x: number; y: number }) => Math.hypot(m.x - n.x, m.y - n.y);
        expect(d(p!, r!)).toBeGreaterThan(d(p!, q!));
        expect(d(p!, q!)).toBeGreaterThan(9);
      }
    }
  });

  it('many VLANs share the last line, and the bundle stays a sensible width', () => {
    const vlan = Array.from({ length: 40 }, (_, i) => i + 100).join(',');
    const art = draw([link('l', fw, right, { vlan, splitVlans: true })], fw, right);
    expect(art.links.get('l')!.strands).toHaveLength(8);
    expect(labelsOf(art).map(words)).toContain('+33 more VLANs');
  });

  it('every line stops outside both devices, and at a name in its way', () => {
    const name = { x: -20, y: 40, w: 96, h: 30 };
    const o = options({ nameBox: (d) => (d.id === 'fw' ? name : null) });
    const pts = draw([link('l', fw, below)], fw, below, o).links.get('l')!.pts;
    expect(pts[0]!.y).toBeGreaterThanOrEqual(name.y + name.h);
    const [box] = solidBoxes([below], o);
    expect(pts[pts.length - 1]!.y).toBeLessThanOrEqual(box!.y);
  });

  it('survives devices on top of one another', () => {
    for (const b of [dev('sw', 0, 0), dev('sw', 30, 5), dev('sw', 0, 45)])
      for (const o of [options(), iso]) {
        const art = draw([link('l', fw, b, { vlan: '10,20', splitVlans: true }), link('m', fw, b, { name: 'x', routing: 'curved' })], fw, b, o);
        const all = [...art.links.values()].flatMap((l) => l.strands.map((s) => s.d + s.heads)).join('') + JSON.stringify(labelsOf(art, o));
        expect(all).not.toMatch(/NaN|Infinity|null/);
      }
  });

  it('bundles by device pair, whichever way round, and skips loops', () => {
    const b = bundles([link('a', fw, right), link('b', right, fw), link('c', fw, fw)]);
    expect([...b.values()].map((g) => g.map((l) => l.id))).toEqual([['a', 'b']]);
  });
});

describe('labels', () => {
  it('names the VLANs a connection carries', () => {
    const one = labelsOf(draw([link('l', fw, right, { vlan: '20' })], fw, right));
    expect(one.map(words)).toEqual(['VLAN 20 Voice']);
    const card = labelsOf(draw([link('l', fw, right, { name: 'Trunk', bandwidth: '10G', vlan: '10,20', lacp: 'Po1' })], fw, right));
    expect(card.map(words)).toEqual(['Trunk 10G / VLANs 10 Users 20 Voice / LACP Po1']);
  });

  it('shows a range or a name as typed rather than guessing', () => {
    expect(labelsOf(draw([link('l', fw, right, { vlan: '1-4094' })], fw, right)).map(words)).toEqual(['VLAN 1-4094']);
    expect(labelsOf(draw([link('l', fw, right, { vlan: 'guest' })], fw, right)).map(words)).toEqual(['VLAN guest']);
    expect(carriedVlans({ vlan: '10, 20 , vlan30' }, new Map())).toEqual({ ids: [10, 20, 30], exact: true });
  });

  const split = { name: 'Trunk', bandwidth: '10G', vlan: '10,20,30', splitVlans: true, sourceInterface: 'x1' };
  it.each([
    ['flat, side by side', right, options()],
    ['flat, one above the other', below, options()],
    ['flat, at an angle', askew, options()],
    ['3D, side by side', right, iso],
    ['3D, one above the other', below, iso],
  ])('each VLAN line has its own label, touching nothing: %s', (_n, b, o) => {
    const art = draw([link('l', fw, b, split)], fw, b, o);
    const labels = labelsOf(art, o, [fw, b]);
    expect(labels.map(words).sort()).toEqual(
      ['Trunk 10G x1 →', 'VLAN 10 Users', 'VLAN 20 Voice', 'VLAN 30 Guest'].sort(),
    );
    labels.forEach((p, i) => labels.slice(i + 1).forEach((q) => expect(overlaps(p, q)).toBe(false)));
    for (const s of solidBoxes([fw, b], o)) for (const l of labels) expect(overlaps(l, s)).toBe(false);
    // Tied to the right lane without colour: it sits on it, or a dot does.
    for (const s of art.links.get('l')!.strands) {
      const label = labels.find((x) => words(x) === `VLAN ${s.vlan!.id} ${s.vlan!.name}`)!;
      const at = label.leader?.dot ?? { x: label.x + label.w / 2, y: label.y + label.h / 2 };
      const near = Math.min(...Array.from({ length: 401 }, (_, i) => alongLine(s.pts, i / 400).p).map((p) => Math.hypot(p.x - at.x, p.y - at.y)));
      expect(near).toBeLessThan(1.5);
      expect(label.color).toBe(s.vlan!.color);
    }
  });

  it('moves along to keep clear of another device', () => {
    const c = center(fw);
    const mid = dev('mid', 250 + c.x - 28, -10);
    const labels = labelsOf(draw([link('l', fw, right, { name: 'Uplink' })], fw, right), options(), [fw, right, mid]);
    for (const s of solidBoxes([mid], options())) expect(overlaps(labels[0]!, s)).toBe(false);
  });

  it('goes where the user put it, measured from the source either way round', () => {
    const at = (a: Device, b: Device) => labelsOf(draw([link('l', a, b, { name: 'N', labelAt: 0.2 })], a, b))[0]!;
    expect(at(fw, right).x).toBeLessThan(200);
    expect(at(right, fw).x).toBeGreaterThan(300);
  });

  it('port names sit at their own ends, or join the label when there is no room', () => {
    const ports = { sourceInterface: 'Gi0/1', targetInterface: 'Te1/1' };
    const long = draw([link('l', right, fw, ports)], fw, right).ports;
    expect(long.find((p) => words(p) === 'Gi0/1')!.x).toBeGreaterThan(300);
    expect(long.find((p) => words(p) === 'Te1/1')!.x).toBeLessThan(200);
    const near = dev('sw', 130, 0);
    const short = draw([link('l', fw, near, ports)], fw, near);
    expect(short.ports).toEqual([]);
    expect(labelsOf(short).map(words)).toEqual(['Gi0/1 → Te1/1']);
  });

  it('bad values from a file never stop the canvas drawing', () => {
    const bad = { vlan: 10, name: 7, bandwidth: {}, sourceInterface: 3, labelAt: 'x', width: NaN } as unknown as Partial<Link>;
    const art = draw([link('l', fw, right, bad)], fw, right);
    expect(words(labelsOf(art)[0]!)).toContain('VLAN 10 Users');
    expect(JSON.stringify([...art.links.values()])).not.toContain('NaN');
  });

  it('hides what it is told to', () => {
    const o = options({ labels: false, interfaces: false });
    const art = draw([link('l', fw, right, { ...split })], fw, right, o);
    expect(art.links.get('l')!.strands).toHaveLength(3);
    expect(labelsOf(art, o)).toEqual([]);
    expect(art.ports).toEqual([]);
  });
});

describe('roundedPath', () => {
  it('rounds a corner and leaves a straight run alone', () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 50, y: 0 }])).toBe('M0 0L50 0');
    expect(roundedPath([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }], 10)).toBe('M0 0L40 0Q50 0 50 10L50 50');
  });
});
