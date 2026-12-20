import { describe, expect, it, vi } from 'vitest';
import { onDialogRequest, requestDialog } from './appEvents';

describe('appEvents', () => {
  it('delivers a request to every listener', () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = onDialogRequest(a);
    const offB = onDialogRequest(b);
    requestDialog({ dialog: 'subnet-calc', cidr: '10.0.0.0/24' });
    expect(a).toHaveBeenCalledWith({ dialog: 'subnet-calc', cidr: '10.0.0.0/24' });
    expect(b).toHaveBeenCalledTimes(1);
    offA();
    offB();
  });

  it('stops delivering after unsubscribe, and is a no-op with no listeners', () => {
    const a = vi.fn();
    const off = onDialogRequest(a);
    off();
    expect(() => requestDialog({ dialog: 'compare' })).not.toThrow();
    expect(a).not.toHaveBeenCalled();
  });

  it('lets a listener unsubscribe itself while being called', () => {
    const calls: string[] = [];
    const off = onDialogRequest(() => {
      calls.push('first');
      off();
    });
    const off2 = onDialogRequest(() => calls.push('second'));
    requestDialog({ dialog: 'compare' });
    requestDialog({ dialog: 'compare' });
    expect(calls).toEqual(['first', 'second', 'second']);
    off2();
  });
});
