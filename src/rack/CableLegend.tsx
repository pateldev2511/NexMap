import { useState } from 'react';
import { CASES } from '@/model/between';
import { CABLE_FAMILIES, FAMILIES, type CableFamily } from '@/model/cableKind';
import type { JoinCase } from '@/model/portFit';
import { cableSwatch, type CableView, type FamilyView } from './cableLook';
import styles from './CableLegend.module.css';

/** What a remembered answer says, in the list where it is taken back. */
const ANSWERS: Record<string, string> = {
  'as-is': 'connect as it is',
  'copper-10g': 'copper module, 10G',
  'copper-1g': 'copper module, 1G',
  converter: 'converter',
  dac: 'DAC',
  aoc: 'AOC',
  'optics-multi': 'multimode modules and fibre',
  'optics-single': 'single-mode modules and fibre',
  breakout: 'breakout cable',
  adapter: 'adapter',
  'fan-out': 'fan-out cord',
  lead: 'lead with both plugs',
};

/**
 * The kinds of cable in view, each as it is drawn: show, dim or hide it, colour all of them by
 * their kind, and take back answers this design keeps about what goes in between.
 */
export function CableLegend({ views, families, onFamilies, byKind, onByKind, joins, onForget }: {
  views: ReadonlyMap<string, CableView>;
  families: FamilyView;
  onFamilies: (next: FamilyView) => void;
  byKind: boolean;
  onByKind: (on: boolean) => void;
  joins: Record<string, string>;
  onForget: (joinCase: JoinCase) => void;
}) {
  const [open, setOpen] = useState(false);
  const counts = new Map<CableFamily, number>();
  for (const v of views.values()) counts.set(v.family, (counts.get(v.family) ?? 0) + 1);
  const shown = CABLE_FAMILIES.filter((f) => counts.has(f));
  const kept = Object.entries(joins);
  if (shown.length === 0 && kept.length === 0) return null;
  const changed = Object.keys(families).length > 0;
  const next = (f: CableFamily) => {
    const { [f]: now, ...rest } = families;
    onFamilies(now === undefined ? { ...rest, [f]: 'dim' } : now === 'dim' ? { ...rest, [f]: 'hide' } : rest);
  };
  const colourOf = (f: CableFamily) => [...views.values()].find((v) => v.family === f)!.color;
  return (
    <div className={styles.legend} role="group" aria-label="Cables" data-tour="cable-key" data-canvas-chrome>
      <button type="button" className={styles.toggle} aria-expanded={open} onClick={() => setOpen(!open)}>
        Cables{changed ? ' · some hidden or dimmed' : ''}
      </button>
      <div className={`${styles.items} ${open ? styles.open : ''}`}>
        {shown.map((f) => {
          const how = families[f];
          const says = how === 'hide' ? 'hidden' : how === 'dim' ? 'dimmed' : 'shown';
          return (
            <button key={f} type="button" className={styles.item} data-family={f} data-how={how ?? 'show'} onClick={() => next(f)}
              title={`${FAMILIES[f].label}: ${says}. Press to ${how === undefined ? 'dim' : how === 'dim' ? 'hide' : 'show'} ${counts.get(f) === 1 ? 'it' : 'them'}.`}
              aria-label={`${FAMILIES[f].label}, ${counts.get(f)}, ${says}`}>
              <svg viewBox="0 0 34 14" width={34} height={14} aria-hidden="true" dangerouslySetInnerHTML={{ __html: cableSwatch({ family: f, color: colourOf(f), sign: f === 'power' ? '' : FAMILIES[f].sign }) }} />
              {FAMILIES[f].label}
              <small>{counts.get(f)}</small>
            </button>
          );
        })}
        {shown.length > 0 && <label className={styles.byKind}><input type="checkbox" checked={byKind} onChange={(e) => onByKind(e.target.checked)} />Colour by kind</label>}
        {changed && <button type="button" className={styles.all} onClick={() => onFamilies({})}>Show all</button>}
        {open && kept.length > 0 && (
          <ul className={styles.kept} aria-label="Answers kept in this design">
            {kept.map(([c, key]) => (
              <li key={c}>
                <span>{CASES[c as JoinCase] ?? c}: {ANSWERS[key] ?? key}</span>
                <button type="button" className={styles.all} onClick={() => onForget(c as JoinCase)}>Ask again</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
