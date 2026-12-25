/** Floor or wall, and areas, as a person meets them in the Rack Designer: by keyboard and screen reader too. */
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useProjectStore } from '@/store/projectStore';
import { RackDesigner } from './RackDesigner';
import { rackAreas } from './areas';
import { templateById } from './rackTemplates';

const s = () => useProjectStore.getState();
const click = (name: string | RegExp, at: { getByRole: typeof screen.getByRole } = screen) => fireEvent.click(at.getByRole('button', { name }));
const shape = () => rackAreas(s().racksAll(), s().locationsAll()).areas.map((a) => [a.name, a.racks.map((r) => r.name).join(' ')]);

beforeEach(() => {
  s().newProject('2026-01-01T00:00:00.000Z');
  localStorage.clear();
});

describe('adding a rack', () => {
  it('asks floor or wall, offers the sizes for it, and makes a room on the way', () => {
    s().addRack('Core');
    render(<RackDesigner />);
    click('+ Rack');
    const dialog = within(screen.getByRole('dialog', { name: 'Add a rack' }));
    expect(dialog.getByRole('radio', { name: 'On the floor' })).toHaveProperty('ariaChecked', 'true');
    fireEvent.keyDown(dialog.getByRole('radio', { name: 'On the floor' }), { key: 'ArrowRight' });
    click(/^15U/, dialog);
    fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'Desk' } });
    fireEvent.change(dialog.getByLabelText('Room'), { target: { value: 'new:' } });
    fireEvent.change(dialog.getByLabelText('Room'), { target: { value: 'Reception' } });
    fireEvent.keyDown(dialog.getByLabelText('Room'), { key: 'Enter' });
    click('Add rack', dialog);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(s().racksAll()[1]).toMatchObject({ name: 'Desk', ruHeight: 15, postType: 'wall', depthMm: 500 });
    expect(shape()).toEqual([['Reception', 'Desk'], ['No room yet', 'Core']]);
    expect(screen.getByRole('button', { name: 'Desk, 15U, on the wall. Open it.' })).toBeTruthy();
    s().undo();
    expect(s().racksAll()).toHaveLength(1);
    expect(s().locationsAll()).toHaveLength(0);
  });

  it('a rack goes from the floor to a wall in its details, as one undo', () => {
    s().addRack('Core');
    render(<RackDesigner />);
    fireEvent.click(screen.getByRole('radio', { name: 'On a wall' }));
    expect(s().racksAll()[0]).toMatchObject({ postType: 'wall', ruHeight: 42 });
    fireEvent.change(screen.getByLabelText('How it is built'), { target: { value: 'open' } });
    expect(s().racksAll()[0]!.presetId).toBe('wall-open-12u');
    s().undo();
    s().undo();
    expect(s().racksAll()[0]!.postType).toBeUndefined();
  });
});

describe('rooms', () => {
  it('a new room needs only a name; one without racks waits in the row', () => {
    s().addRack('Core');
    render(<RackDesigner />);
    click('+ Room');
    const dialog = within(screen.getByRole('dialog', { name: 'New room' }));
    fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'Server room' } });
    fireEvent.click(dialog.getByRole('checkbox', { name: /Core/ }));
    click('Make room', dialog);
    expect(shape()).toEqual([['Server room', 'Core']]);
    click('+ Room');
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Hall' } });
    click('Make room');
    expect(screen.getByRole('region', { name: 'Room: Hall' }).textContent).toContain('Hall');
  });

  it('one can be looked at alone, and the cables out of it still say where they go', () => {
    s().applyRackTemplate(templateById('site-company')!);
    render(<RackDesigner />);
    expect(screen.getByText('2 racks · row view')).toBeTruthy();
    const reception = within(screen.getByRole('region', { name: 'Room: Reception' }));
    fireEvent.click(reception.getByRole('button', { name: 'Look at Reception alone' }));
    expect(screen.queryByRole('region', { name: 'Room: Server room' })).toBeNull();
    expect(screen.getByText('1 rack · row view')).toBeTruthy();
    click('2 cables to Main rack, Server room. Go there.');
    expect(screen.getByRole('region', { name: 'Room: Server room' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Room: Reception' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Rooms to show'), { target: { value: 'all:' } });
    expect(screen.getAllByRole('region', { name: /^Room: / })).toHaveLength(2);
  });

  it('a room is renamed, moved and deleted from its details; its racks stay', () => {
    s().applyRackTemplate(templateById('site-company')!);
    render(<RackDesigner />);
    click('Reception');
    fireEvent.change(screen.getByLabelText('Room name'), { target: { value: 'Front desk' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Move Front desk left along the row' })[0]!);
    expect(shape()).toEqual([['Front desk', 'Reception'], ['Server room', 'Main rack']]);
    click('Delete room…');
    expect(screen.getByRole('dialog', { name: 'Delete Front desk?' }).textContent).toContain('Reception is in it.');
    click('Delete room');
    expect(shape()).toEqual([['Server room', 'Main rack'], ['No room yet', 'Reception']]);
    s().undo();
    expect(shape()).toEqual([['Front desk', 'Reception'], ['Server room', 'Main rack']]);
  });

  it('a cable between rooms is drawn out of each, not across, and asks for its length', () => {
    s().applyRackTemplate(templateById('site-company')!);
    const tie = s().rackCablesAll().find((c) => c.label === 'T-01')!;
    s().updateRackCable(tie.id, { lengthFt: tie.lengthFt }, { lengthFt: undefined });
    const { container } = render(<RackDesigner />);
    const path = container.querySelector(`[data-cable-id="${tie.id}"] path`)!.getAttribute('d')!;
    expect(path.match(/M /g)).toHaveLength(2);
    expect(container.querySelectorAll('[data-sleeve]')).toHaveLength(2);
    expect(screen.getByText('length not known')).toBeTruthy();
    expect(screen.getByText('1 cable between rooms without a length')).toBeTruthy();
    click('Type a length');
    expect(screen.getByLabelText('Cable length in feet')).toBeTruthy();
  });

  it('a project without places looks and stays as it was', () => {
    s().addRack('A');
    s().addRack('B');
    const before = JSON.stringify(s().racksAll());
    render(<RackDesigner />);
    expect(screen.queryByRole('region', { name: /^Room: / })).toBeNull();
    expect(screen.queryByLabelText('Rooms to show')).toBeNull();
    expect(JSON.stringify(s().racksAll())).toBe(before);
  });
});
