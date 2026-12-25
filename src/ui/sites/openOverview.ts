import { usefulLevel } from '@/model/sites';
import { useProjectStore } from '@/store/projectStore';

/** Open the overview at the level that tells most places apart, or at that of the site that is open. */
export function openSitesOverview(): void {
  const s = useProjectStore.getState();
  s.showSites(s.openedSite?.level ?? usefulLevel({ devices: s.devicesAll(), racks: s.racksAll(), locations: s.locationsAll() }));
}
