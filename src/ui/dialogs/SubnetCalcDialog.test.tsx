import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useProjectStore } from '@/store/projectStore';
import { SubnetCalcDialog } from './SubnetCalcDialog';

const s = () => useProjectStore.getState();
/** Store changes made while the dialog is mounted re-render it, so run them inside act(). */
const inAct = <T,>(fn: () => T): T => {
  let out!: T;
  act(() => {
    out = fn();
  });
  return out;
};
const cidrs = () => s().subnetsAll().map((x) => x.cidr);

beforeEach(() => s().newProject('2026-01-01T00:00:00.000Z'));

const open = (initialCidr?: string, onClose = () => {}) =>
  render(<SubnetCalcDialog onClose={onClose} initialCidr={initialCidr} />);
const goTo = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('SubnetCalcDialog', () => {
  it('renders a named modal dialog with three tabs', () => {
    open();
    expect(screen.getByRole('dialog', { name: 'Subnet calculator' })).toBeTruthy();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Calculate',
      'Split',
      'Plan (VLSM)',
    ]);
    expect(screen.getByRole('tabpanel')).toBeTruthy();
  });

  it('prefills from initialCidr, else the first design subnet, else the default', () => {
    const a = open('10.1.0.0/16');
    expect((screen.getByLabelText(/Address range/) as HTMLInputElement).value).toBe('10.1.0.0/16');
    a.unmount();
    s().addSubnet('172.16.0.0/24');
    const b = open();
    expect((screen.getByLabelText(/Address range/) as HTMLInputElement).value).toBe('172.16.0.0/24');
    b.unmount();
    s().newProject('2026-01-01T00:00:00.000Z');
    open();
    expect((screen.getByLabelText(/Address range/) as HTMLInputElement).value).toBe('192.168.1.0/24');
  });

  it('calculates 10.0.0.37/24', () => {
    open('10.0.0.37/24');
    const text = screen.getByRole('tabpanel').textContent ?? '';
    expect(text).toContain('10.0.0.0');
    expect(text).toContain('10.0.0.255');
    expect(text).toContain('255.255.255.0');
    expect(text).toContain('0.0.0.255');
    expect(text).toContain('10.0.0.1');
    expect(text).toContain('10.0.0.254');
    expect(text).toContain('254');
    expect(text).toContain('256');
  });

  it('shows a plain-English error for garbage and disables Add', () => {
    open('nonsense');
    expect(screen.getByRole('alert').textContent).toMatch(/valid IPv4/);
    expect((screen.getByRole('button', { name: 'Add to IP plan' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('names the existing subnets an entered range overlaps', () => {
    const id = s().addSubnet('10.0.0.0/16');
    s().updateSubnet(id, {}, { name: 'Campus' });
    open('10.0.5.0/24');
    expect(screen.getByRole('status').textContent).toMatch(/Campus.*10\.0\.0\.0\/16/);
  });

  it('adds to the IP plan as one undo step, then disables for the duplicate', () => {
    open('192.168.7.9/24');
    fireEvent.click(screen.getByRole('button', { name: 'Add to IP plan' }));
    expect(cidrs()).toEqual(['192.168.7.0/24']);
    expect((screen.getByRole('button', { name: 'Add to IP plan' }) as HTMLButtonElement).disabled).toBe(true);
    inAct(() => s().undo());
    expect(cidrs()).toEqual([]);
  });

  it('splits /24 into four /26 children', () => {
    open('10.0.0.0/24');
    goTo('Split');
    const select = screen.getByLabelText('Split into') as HTMLSelectElement;
    expect(within(select).getByRole('option', { name: '/26 — 4 subnets of 62 hosts' })).toBeTruthy();
    fireEvent.change(select, { target: { value: '26' } });
    const items = within(screen.getByRole('list', { name: 'Resulting subnets' })).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(items[1]!.textContent).toContain('10.0.0.64/26');
    expect(items[1]!.textContent).toContain('10.0.0.65');
  });

  it('caps split options at 256 children', () => {
    open('10.0.0.0/8');
    goTo('Split');
    const select = screen.getByLabelText('Split into') as HTMLSelectElement;
    expect(select.options.length).toBe(8);
    expect(select.options[7]!.value).toBe('16');
  });

  it('Add all skips children already in the plan and is one undo step', () => {
    s().addSubnet('10.0.0.64/26');
    open('10.0.0.0/24');
    goTo('Split');
    fireEvent.change(screen.getByLabelText('Split into'), { target: { value: '26' } });
    expect(screen.getByText('already in plan')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add all 3 to IP plan' }));
    expect(cidrs().sort()).toEqual(['10.0.0.0/26', '10.0.0.128/26', '10.0.0.192/26', '10.0.0.64/26']);
    expect(s().flash).toMatch(/Added 3 subnets/);
    inAct(() => s().undo());
    expect(cidrs()).toEqual(['10.0.0.64/26']);
  });

  it('plans the textbook VLSM allocation for 100/50/25 hosts', () => {
    open('192.168.1.0/24');
    goTo('Plan (VLSM)');
    type('Network 1 name', 'A');
    type('Network 1 hosts needed', '100');
    type('Network 2 name', 'B');
    type('Network 2 hosts needed', '50');
    fireEvent.click(screen.getByRole('button', { name: 'Add a network' }));
    type('Network 3 name', 'C');
    type('Network 3 hosts needed', '25');
    const body = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(body[0]!.textContent).toContain('192.168.1.0/25');
    expect(body[1]!.textContent).toContain('192.168.1.128/26');
    expect(body[2]!.textContent).toContain('192.168.1.192/27');
    expect(screen.getByText(/Free:/).parentElement!.textContent).toContain('192.168.1.224/27');
  });

  it('lists a request that does not fit', () => {
    open('192.168.1.0/24');
    goTo('Plan (VLSM)');
    type('Network 1 hosts needed', '500');
    expect(screen.getByText('Doesn’t fit:')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('Staff (500 hosts)');
  });

  it('respects the reserved checkbox', () => {
    s().addSubnet('192.168.1.0/25');
    open('192.168.1.0/24');
    goTo('Plan (VLSM)');
    type('Network 1 hosts needed', '100');
    expect(within(screen.getByRole('table')).getAllByRole('row')[1]!.textContent).toContain('192.168.1.128/25');
    fireEvent.click(screen.getByLabelText('Avoid subnets already in my IP plan'));
    expect(within(screen.getByRole('table')).getAllByRole('row')[1]!.textContent).toContain('192.168.1.0/25');
  });

  it('plans inside a subnet that is already in the IP plan', () => {
    // The usual way in: IP Plan opens the calculator on the first existing subnet.
    s().addSubnet('192.168.1.0/24');
    s().addSubnet('192.168.0.0/16');
    open('192.168.1.0/24');
    goTo('Plan (VLSM)');
    type('Network 1 hosts needed', '100');
    expect(screen.queryByText('Doesn’t fit:')).toBeNull();
    expect(within(screen.getByRole('table')).getAllByRole('row')[1]!.textContent).toContain('192.168.1.0/25');
  });

  it('Enter in the last row adds a row; Remove drops one', () => {
    open('192.168.1.0/24');
    goTo('Plan (VLSM)');
    fireEvent.keyDown(screen.getByLabelText('Network 1 hosts needed'), { key: 'Enter' });
    expect(screen.queryByLabelText('Network 3 name')).toBeNull();
    fireEvent.keyDown(screen.getByLabelText('Network 2 hosts needed'), { key: 'Enter' });
    expect(screen.getByLabelText('Network 3 name')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove network 3' }));
    expect(screen.queryByLabelText('Network 3 name')).toBeNull();
  });

  it('Add names the subnets, is one undo step, flashes and closes', () => {
    const onClose = vi.fn();
    open('192.168.1.0/24', onClose);
    goTo('Plan (VLSM)');
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 subnets to IP plan' }));
    const subs = s().subnetsAll();
    expect(subs.map((x) => [x.name, x.cidr])).toEqual([
      ['Staff', '192.168.1.0/25'],
      ['Guests', '192.168.1.128/26'],
    ]);
    expect(s().flash).toMatch(/Added 2 subnets/);
    expect(onClose).toHaveBeenCalled();
    inAct(() => s().undo());
    expect(cidrs()).toEqual([]);
  });

  it('moves between tabs with the arrow keys', () => {
    open();
    const calc = screen.getByRole('tab', { name: 'Calculate' });
    calc.focus();
    fireEvent.keyDown(calc, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Split' }).getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Split' }));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: 'Plan (VLSM)' }).getAttribute('aria-selected')).toBe('true');
  });

  it('calls onClose on Escape', () => {
    const onClose = vi.fn();
    open('10.0.0.0/24', onClose);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
