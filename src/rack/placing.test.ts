import { describe, expect, it } from 'vitest';
import type { Device, Rack } from '@/model/types';
import { landing, moveLanding } from './placing';

const rack: Rack = { id: 'r', name: 'Core', ruHeight: 10 };
const sw = { type: 'switch' as const, span: 1, label: 'Switch' };
const at = (ru: number, ruSpan = 1, side: 'front' | 'rear' = 'front', type: Device['type'] = 'switch'): Device => ({
  id: `d${ru}${side}`, kind: 'device', type, name: 'd', x: 0, y: 0, width: 1, height: 1, layerId: 'L',
  rackId: 'r', ru, ruSpan, mount: 'rack', side, bay: 'full',
});

describe('landing', () => {
  it('lands where aimed when it is free, and says so', () => {
    expect(landing(sw, rack, [], 'front', 4)).toMatchObject({ ok: true, label: 'Switch → U4', slot: { ru: 4, side: 'front' } });
  });
  it('takes the nearest free slot when aimed at gear', () => {
    expect(landing(sw, rack, [at(4)], 'front', 4).slot.ru).toBe(3);
  });
  it('keeps tall gear inside the rack', () => {
    expect(landing({ ...sw, span: 4 }, rack, [], 'front', 10)).toMatchObject({ slot: { ru: 7 }, label: 'Switch → U7–U10' });
  });
  it('knows full-depth gear blocks the rear, and shallow gear does not', () => {
    expect(landing(sw, rack, [at(4)], 'rear', 4).slot.ru).not.toBe(4);
    const panel = { ...sw, type: 'patch-panel' as const };
    expect(landing(panel, rack, [at(4, 1, 'front', 'patch-panel')], 'rear', 4).slot.ru).toBe(4);
  });
  it('reports a full rack instead of inventing a slot', () => {
    expect(landing(sw, rack, [at(1, 10)], 'front', 4)).toMatchObject({ ok: false, label: 'No room in Core' });
  });
});

describe('moveLanding', () => {
  const tall = { ...at(3, 2), bay: 'left' as const };
  it('does not collide with itself, and keeps its bay', () => {
    expect(moveLanding(tall, rack, [tall], 'front', 4)).toMatchObject({ ok: true, slot: { ru: 4, ruSpan: 2, bay: 'left' } });
  });
  it('still steps around everything else', () => {
    const wall = at(6, 2);
    expect(moveLanding(at(1), rack, [at(1), wall], 'front', 6).slot.ru).toBe(5);
  });
});
