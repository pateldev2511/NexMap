import { describe, expect, it, vi } from 'vitest';
import { releaseCable, type CablingHost } from './cablingHost';
import type { PortTarget } from './portHit';

const port = (deviceId: string): PortTarget => ({ deviceId, ifaceId: `${deviceId}-1`, x: 0, y: 0, w: 8, h: 8 });
const host = () => ({ tool: true, nextColor: '#fff', flash: null, connect: vi.fn(), move: vi.fn(), unplug: vi.fn(), reject: vi.fn(), noPort: vi.fn() }) satisfies CablingHost;
const grip = { source: port('sw') };

describe('letting go of a cable where it can not go', () => {
  it('over a device without a port for it, says so', () => {
    const h = host();
    releaseCable(h, grip, null, 'fw', () => '');
    expect(h.noPort).toHaveBeenCalledWith('fw');
  });

  it('in open space or back on the device it came from is a changed mind', () => {
    for (const over of [null, 'sw']) {
      const h = host();
      releaseCable(h, grip, null, over, () => '');
      expect(h.noPort).not.toHaveBeenCalled();
      expect(h.connect).not.toHaveBeenCalled();
    }
  });

  it('a plug that was pulled out comes loose in open space only', () => {
    const pulled = { ...grip, replug: { cableId: 'c', end: 'a' as const, origin: port('b'), color: '#fff' } };
    const h = host();
    releaseCable(h, pulled, null, 'fw', () => '');
    expect(h.unplug).not.toHaveBeenCalled();
    releaseCable(h, pulled, null, null, () => '');
    expect(h.unplug).toHaveBeenCalledWith('c');
  });
});
