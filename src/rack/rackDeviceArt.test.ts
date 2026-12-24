import { describe, it, expect } from 'vitest';
import { RACK_DEVICE_PRESETS } from './rackDevicePresets';
import {
  deviceFaceParts,
  deviceGhostParts,
  deviceOppositeFaceParts,
  devicePortLayout,
  RACK_ART_DEFS,
} from './rackDeviceArt';
import type { Device, DeviceType } from '@/model/types';

const panel = { x: 100, y: 50, w: 560, h: 30 };

const withPorts = (type: DeviceType, count: number): Device => ({
  id: 'd', kind: 'device', type, name: 'x', x: 0, y: 0, width: 56, height: 40, layerId: 'L',
  interfaces: Array.from({ length: count }, (_, i) => ({ id: `p${i}`, name: `${i}` })),
});

/** Distinct Y bands the ports occupy = the number of visual rows. */
const rowCount = (rects: { y: number }[]) => new Set(rects.map((r) => Math.round(r.y))).size;

describe('devicePortLayout — faceplate realism (W2)', () => {
  it('a 24-port PATCH panel lays out in ONE row, not 2x12', () => {
    const rects = devicePortLayout(withPorts('patch-panel', 24), panel);
    expect(rects).toHaveLength(24);
    expect(rowCount(rects)).toBe(1);
  });

  // BEHAVIOUR CHANGE (user decision, 2026-08-09): a 48-port panel is now TWO rows.
  // One row of 48 keystones would need ~744mm across a ~450mm 19" panel — it does
  // not exist as hardware, and drawing it produced ~6.4mm jacks, under half a real
  // keystone. Density is now derived: 24 per row.
  it('a 24-port patch panel is one row', () => {
    expect(rowCount(devicePortLayout(withPorts('patch-panel', 24), panel))).toBe(1);
  });

  it('a 48-port patch panel is TWO rows of 24, matching real hardware', () => {
    const rects = devicePortLayout(withPorts('patch-panel', 48), panel);
    expect(rowCount(rects)).toBe(2);
    expect(rects).toHaveLength(48);
  });

  it('patch keystones are banked in 6s (a wider gap every 6th port)', () => {
    const rects = devicePortLayout(withPorts('patch-panel', 24), panel);
    const dxs = rects.slice(1).map((r, i) => r.x - rects[i]!.x);
    const normal = Math.min(...dxs);
    // The gaps after ports 6/12/18 are wider than the within-bank pitch.
    const wide = dxs.filter((d) => d > normal + 3);
    expect(wide.length).toBe(3);
  });

  it('a 48-port SWITCH keeps two staggered rows (odd top / even bottom)', () => {
    const rects = devicePortLayout(withPorts('switch', 48), panel);
    expect(rowCount(rects)).toBe(2);
  });

  // The bug my first W2a attempt missed: the VISIBLE patch panel is drawn by a
  // photo skin (rackPhotoSkins.patchPanelSkin), a different code path from
  // devicePortLayout. Testing devicePortLayout alone passed while the rendered
  // panel still showed 2 rows AND its ports no longer lined up with the cable
  // hit markers. This tests the ACTUAL rendered output + the alignment.
  it('the RENDERED patch panel (deviceFaceParts) draws port numbers in one row', () => {
    // Panduit/patch-panel matches the photo-skin path, not the fallback art.
    const dev = withPorts('patch-panel', 24);
    dev.vendor = 'Panduit';
    const svg = join(deviceFaceParts(dev, panel));
    // Port numbers are the only purely numeric text on the plate.
    const ys = [...svg.matchAll(/<text\b[^>]*>\d+</g)]
      .map((m) => m[0])
      .map((t) => Math.round(parseFloat(/\by="([\d.]+)"/.exec(t)![1]!)));
    expect(ys.length).toBeGreaterThanOrEqual(20); // most of 24 ports numbered
    expect(new Set(ys).size).toBe(1); // ONE row, not two
  });

  it('drawn patch ports align with the cable hit markers (no click desync)', () => {
    const dev = withPorts('patch-panel', 24);
    dev.vendor = 'Panduit';
    // Hit markers come from devicePortLayout; both must use the same layout.
    const markerXs = devicePortLayout(dev, panel).map((r) => Math.round(r.x));
    const svg = join(deviceFaceParts(dev, panel));
    const jackXs = [...svg.matchAll(/<rect\b[^>]*>/g)]
      .map((m) => m[0])
      .filter((r) => r.includes('data-fx="jack"'))
      .map((r) => Math.round(parseFloat(/\bx="([\d.]+)"/.exec(r)![1]!)));
    expect(jackXs.length).toBe(24);
    // Every drawn jack sits at a hit-marker x (same layout → same coordinates).
    expect(jackXs.every((jx) => markerXs.some((mx) => Math.abs(mx - jx) <= 1))).toBe(true);
  });

  it('a generic UPS renders a battery+LCD faceplate, not PSU fan grilles', () => {
    const ups: Device = {
      id: 'u', kind: 'device', type: 'ups', name: 'UPS 1', x: 0, y: 0, width: 56, height: 88, layerId: 'L',
      interfaces: [],
    };
    const svg = join(deviceFaceParts(ups, { x: 100, y: 50, w: 560, h: 88 }));
    expect(svg).toContain('url(#rkLCD)'); // status LCD
    expect((svg.match(/url\(#rkLedG\)/g) ?? []).length).toBeGreaterThanOrEqual(3); // charge bar segments
  });

  it('a vendor-skinned APC UPS uses its photo skin, not the fallback', () => {
    const apc: Device = {
      id: 'u', kind: 'device', type: 'ups', name: 'UPS 1', vendor: 'APC', model: 'Smart-UPS SRT 2200',
      x: 0, y: 0, width: 56, height: 88, layerId: 'L', interfaces: [],
    };
    const svg = join(deviceFaceParts(apc, { x: 100, y: 50, w: 560, h: 88 }));
    expect(svg).toContain('#7f1d1d'); // the APC skin's red UPS badge — skin took precedence
  });

  it('router / LB / WLC render as appliances (accent + console, no SFP cages)', () => {
    const cases: [DeviceType, string][] = [
      ['router', '#2563eb'],
      ['load-balancer', '#ef4444'],
      ['wireless-controller', '#14b8a6'],
    ];
    for (const [type, accent] of cases) {
      const svg = join(deviceFaceParts(withPorts(type, 8), panel));
      expect(svg).toContain(accent); // type-colored accent stripe
      expect(svg).toContain('#38bdf8'); // console port (light-blue border)
      expect(svg).toContain('#f59e0b'); // mgmt port (amber border)
    }
  });

  it('a vendor-skinned appliance still uses its photo skin, not the fallback', () => {
    const f5: Device = {
      id: 'l', kind: 'device', type: 'load-balancer', name: 'LB', vendor: 'F5', model: 'BIG-IP',
      x: 0, y: 0, width: 56, height: 40, layerId: 'L',
      interfaces: [{ id: 'p0', name: '1.1' }],
    };
    const svg = join(deviceFaceParts(f5, panel));
    // The load-balancer skin (applianceFrontSkin) runs before panelKindFor; it
    // does not emit the fallback's amber mgmt port + blue console pair.
    const hasFallbackConsolePair = svg.includes('#38bdf8') && svg.includes('#f59e0b');
    expect(hasFallbackConsolePair).toBe(false);
  });

  it('a rail-mounted PDU renders a vertical outlet strip (not a horizontal panel)', () => {
    const pdu: Device = {
      id: 'p', kind: 'device', type: 'ups', name: 'PDU 1', mount: 'rail',
      x: 0, y: 0, width: 16, height: 240, layerId: 'L',
      interfaces: Array.from({ length: 8 }, (_, i) => ({ id: `o${i}`, name: `C13-${i}` })),
    };
    // A rail strip: narrow and tall.
    const stripPanel = { x: 500, y: 40, w: 16, h: 240 };
    const parts = deviceFaceParts(pdu, stripPanel);
    const svg = join(parts);
    // Outlets are stacked in a column: many distinct Y, essentially one X.
    const outlets = [...svg.matchAll(/<rect\b[^>]*>/g)]
      .map((m) => m[0])
      .filter((r) => r.includes('data-fx="outlet"'))
      .map((r) => ({
        x: Math.round(parseFloat(/\bx="([\d.]+)"/.exec(r)![1]!)),
        y: Math.round(parseFloat(/\by="([\d.]+)"/.exec(r)![1]!)),
      }));
    expect(outlets.length).toBeGreaterThanOrEqual(6); // most of 8 outlets fit
    expect(new Set(outlets.map((o) => o.y)).size).toBeGreaterThanOrEqual(6); // stacked vertically
    expect(new Set(outlets.map((o) => o.x)).size).toBe(1); // single column
  });
});

function dev(type: DeviceType, over: Partial<Device> = {}): Device {
  return {
    id: 'd', kind: 'device', type, name: 'core-sw', x: 0, y: 0, width: 56, height: 40, layerId: 'L',
    interfaces: Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, name: `Gi0/${i}` })),
    ...over,
  };
}

const join = (parts: string[]) => parts.join('');

describe('rackDeviceArt — export-safe shared art', () => {
  it('defs declare the gradients exactly once', () => {
    expect(RACK_ART_DEFS).toContain('id="rkMetal"');
    expect(RACK_ART_DEFS).toContain('id="rkLedG"');
    expect(RACK_ART_DEFS.startsWith('<defs>')).toBe(true);
  });

  it('every panel kind returns well-formed, var-free, name-escaped parts', () => {
    const types: DeviceType[] = ['switch', 'firewall', 'patch-panel', 'server', 'ups', 'patch-panel'];
    for (const t of types) {
      const parts = deviceFaceParts(dev(t, { name: 'MDF "A"' }), panel);
      expect(parts.length).toBeGreaterThan(0);
      const svg = join(parts);
      expect(svg).not.toContain('var('); // device art is literal hex
      expect(svg.startsWith('<')).toBe(true);
      expect(svg).toContain('MDF &quot;A&quot;'); // escaped device name
    }
  });

  it('switch draws one jack per port + SFP cages', () => {
    const device = dev('switch');
    const svg = join(deviceFaceParts(device, panel));
    expect(svg.match(/href="#rkJack"/g)).toHaveLength(device.interfaces!.length);
    expect(svg).toContain('data-fx="cage"');
  });

  it('every stamped part exists in the shared defs (a missing one would draw nothing)', () => {
    const kinds: DeviceType[] = ['switch', 'router', 'firewall', 'patch-panel', 'server', 'storage', 'ups', 'generic'];
    for (const type of kinds)
      for (const face of ['front', 'rear'] as const)
        for (const vendor of [undefined, 'Cisco', 'Dell', 'APC', 'Panduit', 'Fortinet']) {
          const svg = join(deviceFaceParts(dev(type, { vendor }), { ...panel, h: 84 }, face));
          for (const [, id] of svg.matchAll(/(?:href="#|url\(#)(\w+)/g))
            expect(RACK_ART_DEFS).toContain(`id="${id}"`);
        }
  });

  it('a generic device named as a cable manager gets rings, one with ports does not', () => {
    const rings = (d: Device) => join(deviceFaceParts(d, panel)).includes('fill="none" stroke="#0d1116"');
    expect(rings(dev('generic', { name: 'cm-01', interfaces: [] }))).toBe(true);
    expect(rings(dev('generic', { name: 'Cable manager 2', interfaces: [] }))).toBe(true);
    expect(rings(dev('generic', { name: 'Cable modem' }))).toBe(false);
  });

  it('patch panel numbers its ports', () => {
    const svg = join(deviceFaceParts(dev('patch-panel'), panel));
    expect(svg).toMatch(/>1<\/text>/);
    expect(svg).toContain('url(#rkPatch)'); // metallic faceplate
  });

  it('server draws drive bays with activity LEDs', () => {
    const svg = join(deviceFaceParts(dev('server', { interfaces: [] }), { ...panel, h: 84 }));
    expect((svg.match(/url\(#rkLedG\)/g) ?? []).length).toBeGreaterThanOrEqual(6); // a LED per bay
  });

  it('a featureless device (blank) has cage screws, no jacks', () => {
    const svg = join(deviceFaceParts(dev('text' as DeviceType, { interfaces: [] }), panel));
    expect(svg).not.toContain('url(#rkLedG)');
    expect(svg).toContain('chassis' in {} ? '' : '#3a4654'); // screw color present
  });

  it('handles a device with zero interfaces without crashing', () => {
    expect(() => deviceFaceParts(dev('switch', { interfaces: [] }), panel)).not.toThrow();
  });
});

describe('deviceFaceParts — rear faceplate', () => {
  it('full-depth gear shows a power+cooling rear, not a mirror of the front jacks', () => {
    const front = join(deviceFaceParts(dev('switch'), panel, 'front'));
    const rear = join(deviceFaceParts(dev('switch'), panel, 'rear'));
    expect(rear).not.toBe(front);
    expect(rear).toContain('data-fx="fan"');
    expect(rear).not.toContain('#rkJack'); // no front RJ45 jacks on the rear
    expect(rear).toContain('core-sw'); // name still labeled
  });

  it('shallow gear (patch panel) renders the same both faces', () => {
    const front = join(deviceFaceParts(dev('patch-panel'), panel, 'front'));
    const rear = join(deviceFaceParts(dev('patch-panel'), panel, 'rear'));
    expect(rear).toBe(front);
  });

  it('defaults to the front face when not specified', () => {
    expect(join(deviceFaceParts(dev('switch'), panel))).toBe(join(deviceFaceParts(dev('switch'), panel, 'front')));
  });
});

describe('deviceFaceParts — lifecycle status overlay', () => {
  it('draws nothing extra for active/unset, a dot for planned, a scrim for decommissioned', () => {
    const base = join(deviceFaceParts(dev('switch'), panel));
    const active = join(deviceFaceParts(dev('switch', { status: 'active' }), panel));
    expect(active.length).toBe(base.length); // 'active' adds no overlay

    const planned = join(deviceFaceParts(dev('switch', { status: 'planned' }), panel));
    expect(planned).toContain('stroke-dasharray="5 3"'); // dashed "planned" outline
    expect(planned).toContain('#3b82f6'); // planned status color

    const decom = join(deviceFaceParts(dev('switch', { status: 'decommissioned' }), panel));
    expect(decom).toContain('fill-opacity="0.42"'); // faded scrim
    expect(decom).toContain('#ef4444'); // decommissioned status color
  });
});

describe('deviceGhostParts — opposite-face back-of-chassis', () => {
  it('labels the real face and the device name, var-free', () => {
    const svg = join(deviceGhostParts(dev('switch', { name: 'sw-rear' }), panel, 'front'));
    expect(svg).toContain('rear · sw-rear'); // viewing front → device is on the rear
    expect(svg).not.toContain('var(');
    expect(svg).not.toContain('url(#rkLedG)'); // no live link LEDs — it's a ghost
  });

  it('flips the label when viewing the rear face', () => {
    const svg = join(deviceGhostParts(dev('server', { name: 'esxi-01' }), panel, 'rear'));
    expect(svg).toContain('front · esxi-01');
  });

  it('escapes a hostile device name', () => {
    const svg = join(deviceGhostParts(dev('switch', { name: 'a"<b' }), panel, 'front'));
    expect(svg).not.toContain('<b');
    expect(svg).toContain('&lt;');
  });

  it('emits a hatched slab (lines) without throwing', () => {
    expect(() => deviceGhostParts(dev('switch'), panel, 'front')).not.toThrow();
    expect(join(deviceGhostParts(dev('switch'), panel, 'front'))).toContain('<line');
  });
});

describe('deviceOppositeFaceParts — realistic opposite aisle', () => {
  it('renders full-depth devices as rear hardware instead of a muted ghost label', () => {
    const svg = join(deviceOppositeFaceParts(dev('server', { name: 'esxi-01' }), { ...panel, h: 84 }, 'rear'));
    expect(svg).toContain('esxi-01');
    expect(svg).toContain('url(#rkLedG)');
    expect(svg).not.toContain('front · esxi-01');
  });

  it('keeps shallow opposite-face gear as a ghost occupancy hint', () => {
    const svg = join(deviceOppositeFaceParts(dev('patch-panel', { name: 'patch-rear' }), panel, 'front'));
    expect(svg).toContain('rear · patch-rear');
    expect(svg).not.toContain('url(#rkLedG)');
  });
});

// hideFaceplateText must suppress the device NAME on BOTH render paths (the photo
// skin AND the parametric chassis fallback) — the two-renderer trap that bit patch
// panels. Every faceplate name carries data-facelabel; brand badges / ports do not.
describe('deviceFaceParts — hide faceplate name labels', () => {
  it('SKIN path (Cisco switch): name label present by default, gone when hidden', () => {
    const cisco = dev('switch', { vendor: 'Cisco', model: 'C9300', name: 'core-sw' });
    expect(join(deviceFaceParts(cisco, panel, 'front', false))).toContain('data-facelabel');
    expect(join(deviceFaceParts(cisco, panel, 'front', true))).not.toContain('data-facelabel');
  });

  it('CHASSIS fallback (unbranded switch): name present by default, gone when hidden', () => {
    const plain = dev('switch', { vendor: undefined, model: undefined, name: 'edge-sw-01' });
    const shown = join(deviceFaceParts(plain, panel, 'front', false));
    expect(shown).toContain('data-facelabel');
    expect(shown).toContain('edge-sw-01');
    const hidden = join(deviceFaceParts(plain, panel, 'front', true));
    expect(hidden).not.toContain('data-facelabel');
    expect(hidden).not.toContain('edge-sw-01');
  });

  it('keeps the realistic faceplate — LED/ports survive when the name is hidden', () => {
    const cisco = dev('switch', { vendor: 'Cisco', name: 'core-sw' });
    // hiding the name does not blank the whole faceplate (LED glow still there)
    expect(join(deviceFaceParts(cisco, panel, 'front', true))).toContain('url(#rkLedG)');
  });
});

describe('rack art stays cheap to repaint', () => {
  it('uses no SVG filters: blurs re-run on every repaint and sank panning to 3 fps', () => {
    expect(RACK_ART_DEFS).not.toContain('<filter');
    for (const type of ['switch', 'server', 'ups', 'patch-panel', 'generic'] as DeviceType[])
      expect(join(deviceFaceParts(dev(type), panel))).not.toContain('filter=');
  });
});

describe('deviceFaceParts — every library unit, both faces', () => {
  const ports = (n: number, name = (i: number) => `Gi1/0/${i + 1}`) =>
    Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: name(i) }));

  it('library thumbnails and short rail strips never emit a negative size', () => {
    for (const p of RACK_DEVICE_PRESETS) {
      const d = dev(p.type, {
        name: p.name ?? p.label, rackAccessory: p.accessory, mount: p.mount, ruSpan: p.span,
        interfaces: ports(Math.min(p.ports, 48), p.portName),
      });
      const box = p.mount === 'rail'
        ? { x: 50, y: 5, w: 16, h: 30 }
        : { x: 5, y: 5, w: 112, h: Math.max(22, Math.min(34, p.span * 13)) };
      for (const face of ['front', 'rear'] as const) {
        const svg = join(deviceFaceParts(d, box, face));
        expect(svg, `${p.key} ${face}`).not.toMatch(/(width|height|rx|r)="-/);
        expect(svg, `${p.key} ${face}`).not.toContain('NaN');
      }
    }
  });

  it('a PDU strip too short for its outlets draws fewer of them', () => {
    const pdu = dev('ups', { name: 'PDU 1', mount: 'rail', interfaces: ports(8) });
    const drawn = devicePortLayout(pdu, { x: 50, y: 5, w: 16, h: 30 });
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.length).toBeLessThan(8);
    expect(devicePortLayout(pdu, { x: 50, y: 5, w: 16, h: 240 })).toHaveLength(8);
  });

  it('a branded rail PDU still draws as an outlet strip, lettered with its feed', () => {
    const pdu = dev('ups', { name: 'PDU', vendor: 'APC', model: 'AP8853', mount: 'rail', powerFeed: 'B', interfaces: ports(8) });
    const svg = join(deviceFaceParts(pdu, { x: 500, y: 40, w: 16, h: 240 }));
    expect(svg).toContain('data-feed="B"');
    expect(svg).not.toContain('url(#rkLCD)');
  });

  it('a rail-mounted cable manager draws a finger duct per U, not PDU outlets', () => {
    const vm = dev('generic', { name: 'Vertical manager 1', mount: 'rail', rackAccessory: 'cable-manager', ruSpan: 8, interfaces: [] });
    const svg = join(deviceFaceParts(vm, { x: 500, y: 40, w: 16, h: 240 }));
    expect([...svg.matchAll(/<rect\b[^>]*height="4"[^>]*>/g)].length).toBe(8);
    expect(svg).not.toContain('url(#rkLedG)');
  });

  it('a 24-port patch panel fits a half-width bay', () => {
    const half = { x: 10, y: 0, w: 288, h: 30 };
    const rects = devicePortLayout(dev('patch-panel', { interfaces: ports(24) }), half);
    expect(Math.max(...rects.map((r) => r.x + r.w))).toBeLessThanOrEqual(half.x + half.w);
  });
});
