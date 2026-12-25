import { useMemo } from 'react';
import { siteCards, sitesOf, type SiteCard, type SiteLevel, type SitePlan } from '@/model/sites';
import type { Severity } from '@/model/types';
import { useProjectStore } from '@/store/projectStore';

export const SEVERITY_WORD: Record<Severity, string> = { info: 'Note', warn: 'Warning', error: 'Error', critical: 'Critical' };

export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The design by site, worked out again when it changes. */
export function useSites(level: SiteLevel): { plan: SitePlan; cards: SiteCard[] } {
  const rev = useProjectStore((s) => s.rev);
  const issues = useProjectStore((s) => s.issues);
  const plan = useMemo(() => {
    void rev;
    const s = useProjectStore.getState();
    return sitesOf({ devices: s.devicesAll(), racks: s.racksAll(), locations: s.locationsAll() }, level);
  }, [rev, level]);
  const cards = useMemo(() => siteCards(plan, useProjectStore.getState().linksAll(), issues), [plan, issues]);
  return { plan, cards };
}

/** "28 devices and 15 more in racks" */
export const sizeText = (c: Pick<SiteCard, 'devices' | 'racked'>): string =>
  c.devices.length === 0
    ? `${count(c.racked.length, 'device')} in racks`
    : `${count(c.devices.length, 'device')}${c.racked.length > 0 ? `, ${c.racked.length} more in racks` : ''}`;

/** A card in one sentence, for a screen reader. */
export function cardText(c: SiteCard): string {
  const links = c.links.length === 0 ? 'No links to others' : `Links to ${c.links.map((l) => (l.count > 1 ? `${l.name} (${l.count})` : l.name)).join(', ')}`;
  const found = c.worst ? `${count(c.findings, 'finding')}, the worst: ${SEVERITY_WORD[c.worst.severity]}, ${c.worst.message.replace(/\.$/, '')}` : 'Nothing found';
  return `${c.name}. ${sizeText(c)}. ${found}. ${links}.`;
}
