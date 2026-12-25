import { beforeEach, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useProjectStore } from '@/store/projectStore';
import { createDevice, createInterface } from '@/model/schema';
import { ConnectPortsDialog } from './ConnectPortsDialog';

const s = () => useProjectStore.getState();
beforeEach(() => s().newProject('2026-01-01T00:00:00.000Z'));

it('offers only ports the first one fits, and lets go of a choice that no longer does', () => {
  const rackId = s().addRack('A');
  const make = (name: string, ru: number, ports: string[]) => ({
    ...createDevice('server', 0, 0, s().defaultLayerId()), name, rackId, ru, ruSpan: 1, interfaces: ports.map((p) => createInterface(p)),
  });
  s().importObjects([make('web-01', 1, ['PSU-A', 'eth0']), make('web-02', 2, ['Outlet 1', 'eth0'])], []);
  render(<ConnectPortsDialog rackId={rackId} onClose={() => {}} />);
  /** From device, from port, to device, to port: remade on every change. */
  const box = (n: number) => screen.getAllByRole('combobox')[n] as HTMLSelectElement;
  const pick = (el: HTMLSelectElement, text: string) =>
    fireEvent.change(el, { target: { value: [...el.options].find((o) => o.text.startsWith(text))!.value } });
  const state = () => [...box(3).options].slice(1).map((o) => [o.text, o.disabled]);

  pick(box(1), 'PSU-A');
  expect(state()).toEqual([['eth0 (does not fit)', true], ['Outlet 1 (available)', false]]);
  pick(box(3), 'Outlet 1');
  pick(box(1), 'eth0');
  expect(box(3).value).toBe('');
});
