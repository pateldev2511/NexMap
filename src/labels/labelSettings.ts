/** What the label dialog remembers between visits (a preference of this browser, not the file). */
import { readPref, writePref } from '@/lib/prefs';
import { DEFAULT_FIELDS, type LabelFields, type LabelKind } from './labelContent';
import type { LabelStyle } from './labelLayout';
import { clampNum, customStock, DEFAULT_CUSTOM, safeCustom, SHEETS, TAPES, type CustomSheet, type LabelStock } from './labelStock';

export interface LabelSettings {
  kind: LabelKind;
  /** Stock per kind: small dots for ports, bigger stickers for devices. */
  stock: Record<LabelKind, string>;
  fields: LabelFields;
  style: LabelStyle;
  cableDia: number;
  ends: 'both' | 'scope';
  copies: number;
  tapeLength: 'auto' | number;
  custom: CustomSheet;
  nudgeX: number;
  nudgeY: number;
}

const KEY = 'nexmap.labels';

/** US Letter stock where that is what shops sell. */
export function defaultStock(locale: string): Record<LabelKind, string> {
  return /-(US|CA|MX|PH)\b/i.test(locale)
    ? { cables: '5160', devices: '5160', ports: '5167' }
    : { cables: 'L7651', devices: 'L7160', ports: 'L4731' };
}

export function stockById(id: string, custom: CustomSheet): LabelStock | undefined {
  return id === 'custom' ? customStock(custom) : (SHEETS.find((s) => s.id === id) ?? TAPES.find((t) => t.id === id));
}

export function safeSettings(raw: unknown, locale: string): LabelSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const custom = safeCustom(r.custom ?? DEFAULT_CUSTOM);
  const stock = defaultStock(locale);
  const saved = (r.stock && typeof r.stock === 'object' ? r.stock : {}) as Record<string, unknown>;
  for (const k of ['cables', 'devices', 'ports'] as const) {
    const id = saved[k];
    if (typeof id === 'string' && stockById(id, custom)) stock[k] = id;
  }
  const fields = { ...DEFAULT_FIELDS };
  const savedFields = (r.fields && typeof r.fields === 'object' ? r.fields : {}) as Record<string, unknown>;
  for (const k of Object.keys(fields) as (keyof LabelFields)[]) {
    if (typeof savedFields[k] === 'boolean') fields[k] = savedFields[k];
  }
  return {
    kind: r.kind === 'devices' || r.kind === 'ports' ? r.kind : 'cables',
    stock,
    fields,
    style: r.style === 'flag' ? 'flag' : 'flat',
    cableDia: clampNum(r.cableDia, 1, 30, 6),
    ends: r.ends === 'scope' ? 'scope' : 'both',
    copies: Math.round(clampNum(r.copies, 1, 20, 1)),
    tapeLength: typeof r.tapeLength === 'number' ? clampNum(r.tapeLength, 10, 300, 50) : 'auto',
    custom,
    nudgeX: clampNum(r.nudgeX, -10, 10, 0),
    nudgeY: clampNum(r.nudgeY, -10, 10, 0),
  };
}

export function loadLabelSettings(): LabelSettings {
  let raw: unknown;
  try {
    raw = JSON.parse(readPref(KEY) ?? 'null');
  } catch {
    raw = null;
  }
  return safeSettings(raw, typeof navigator === 'undefined' ? '' : navigator.language);
}

export function saveLabelSettings(s: LabelSettings): void {
  writePref(KEY, JSON.stringify(s));
}
