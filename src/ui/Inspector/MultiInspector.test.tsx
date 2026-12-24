import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useProjectStore } from '@/store/projectStore';
import { Inspector } from './Inspector';

const s = () => useProjectStore.getState();
let ids: string[];

beforeEach(() => {
  s().newProject('2026-01-01T00:00:00.000Z');
  ids = [0, 1, 2].map((i) => s().addDeviceAt('switch', i * 200, 0));
  s().updateDevice(ids[0]!, {}, { vendor: 'Cisco' });
  s().addVlan(10, 'Users');
  s().connect(ids[0]!, ids[1]!);
  s().connect(ids[1]!, ids[2]!);
  s().endEdit();
  act(() => s().select(ids));
});

const vendors = () => ids.map((id) => s().getDevice(id)!.vendor);

describe('editing several at once', () => {
  it('sets a field on all of them in one undo step', () => {
    render(<Inspector />);
    const field = screen.getByLabelText('Vendor of all') as HTMLInputElement;
    expect(field.placeholder).toBe('They differ');
    fireEvent.change(field, { target: { value: 'Juniper' } });
    expect(vendors()).toEqual(['Cisco', undefined, undefined]); // not letter by letter
    fireEvent.blur(field);
    expect(vendors()).toEqual(['Juniper', 'Juniper', 'Juniper']);
    act(() => s().undo());
    expect(vendors()).toEqual(['Cisco', undefined, undefined]);
  });

  it('visiting a field without typing changes nothing', () => {
    render(<Inspector />);
    const field = screen.getByLabelText('Vendor of all');
    fireEvent.focus(field);
    fireEvent.blur(field);
    expect(vendors()).toEqual(['Cisco', undefined, undefined]);
  });

  it('puts a VLAN on every connection between the selected devices', () => {
    render(<Inspector />);
    expect(screen.getByText('2 connections between them')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /10\s*Users/ }));
    expect(s().linksAll().map((l) => l.vlan)).toEqual(['10', '10']);
  });
});
