/**
 * Which devices take a configuration, and in which syntax. Kept apart from the
 * generators so the inspector can ask without loading them.
 */
import type { Device } from '@/model/types';
import { kindOf } from './kind';
import { safeText } from './sanitize';

export type ConfigSyntax = 'cisco-ios' | 'arista-eos' | 'junos' | 'aruba-cx' | 'routeros' | 'netplan';

export const CONFIG_SYNTAXES: readonly { id: ConfigSyntax; label: string; ext: string }[] = [
  { id: 'cisco-ios', label: 'Cisco IOS / IOS-XE', ext: 'cfg' },
  { id: 'arista-eos', label: 'Arista EOS', ext: 'cfg' },
  { id: 'junos', label: 'Juniper Junos (set)', ext: 'conf' },
  { id: 'aruba-cx', label: 'Aruba AOS-CX', ext: 'cfg' },
  { id: 'routeros', label: 'MikroTik RouterOS', ext: 'rsc' },
  { id: 'netplan', label: 'Linux netplan', ext: 'yaml' },
];

export const syntaxInfo = (id: ConfigSyntax) => CONFIG_SYNTAXES.find((s) => s.id === id)!;

export interface SyntaxChoice {
  syntax: ConfigSyntax;
  /**
   * 'match': the vendor or type says so. 'guess': nothing does. 'unsupported': the
   * vendor is known and none of the syntaxes fit; `syntax` is only something to show.
   */
  fit: 'match' | 'guess' | 'unsupported';
  /** Why, when it isn't a match. */
  reason?: string;
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** The syntax a device most likely speaks, from its type, vendor and model. */
export function defaultSyntax(device: Pick<Device, 'type' | 'vendor' | 'model'>): SyntaxChoice {
  const vendor = text(device.vendor).toLowerCase();
  const model = text(device.model).toLowerCase();
  const all = `${vendor} ${model}`;
  const match = (syntax: ConfigSyntax): SyntaxChoice => ({ syntax, fit: 'match' });
  const none = (what: string, syntax: ConfigSyntax = 'cisco-ios'): SyntaxChoice => ({
    syntax,
    fit: 'unsupported',
    reason: `NexMap has no syntax for ${what}; ${syntaxInfo(syntax).label} is only shown as an example`,
  });

  if (kindOf(device.type) === 'host') {
    return /windows|hyper-?v|esxi|vmware|vsphere/.test(all) ? none('this operating system', 'netplan') : match('netplan');
  }
  if (/mikrotik|routeros/.test(all) || (!vendor && /^(?:ccr|crs|rb)\d/.test(model))) return match('routeros');
  if (/arista/.test(all)) return match('arista-eos');
  if (/juniper|junos/.test(all) || (!vendor && /^(?:ex|qfx|mx|srx|acx|ptx)\d{2}/.test(model))) return match('junos');
  if (/cisco/.test(vendor) || (!vendor && /cisco|catalyst|nexus|^(?:isr|asr|c9\d)/.test(model))) {
    if (/nexus|nx-?os|\bn[2-9]k|\bn9\d/.test(all)) return none('Cisco NX-OS');
    if (/ios-?xr|\basr[ -]?9\d|\bncs/.test(all)) return none('Cisco IOS-XR');
    if (/meraki|\bm[sxr]\d/.test(all)) return none('Cisco Meraki');
    if (/firepower|\bfpr|\basa\b|\basa\d|\bftd\b/.test(all) || device.type === 'firewall') return none('Cisco firewalls');
    if (/\b(?:sg|cbs)\d/.test(all)) return none('Cisco Small Business switches');
    return match('cisco-ios');
  }
  if (/aruba|\bhpe?\b|hewlett/.test(vendor)) {
    const cx = /\bcx\b|\b(?:4100|6[0-4]\d\d|8[34]\d\d|9300|10000)/.test(model);
    if (cx) return match('aruba-cx');
    if (device.type === 'switch' && !model) {
      return { syntax: 'aruba-cx', fit: 'guess', reason: 'no model is set, so AOS-CX is a guess' };
    }
    return none(`${safeText(`${text(device.vendor)} ${text(device.model)}`, 60)}`);
  }
  if (vendor) return none(safeText(device.vendor, 40) || 'this vendor');
  return { syntax: 'cisco-ios', fit: 'guess', reason: 'no vendor is set, so Cisco IOS is a guess' };
}

const CONFIGURABLE: ReadonlySet<Device['type']> = new Set<Device['type']>([
  'switch', 'router', 'firewall', 'wireless-controller', 'load-balancer', 'server', 'vm',
]);

/** Gear someone would write a configuration for. Access points only when they run RouterOS. */
export function isConfigurable(device: Pick<Device, 'type' | 'vendor' | 'model'>): boolean {
  if (CONFIGURABLE.has(device.type)) return true;
  return device.type === 'access-point' && /mikrotik|routeros/i.test(`${text(device.vendor)} ${text(device.model)}`);
}
