import { useEffect, useMemo, useRef, useState } from 'react';
import { linksOut, levelInfo } from '@/model/sites';
import type { Device } from '@/model/types';
import { useProjectStore } from '@/store/projectStore';
import { NexIcon } from '@/ui/icons/NexIcon';
import { count, useSites } from './useSites';
import styles from './Sites.module.css';

/** Over the canvas while one site is open: which one, where its links go on, and the way back. */
export function SiteBar({ readOnly = false }: { readOnly?: boolean }) {
  const opened = useProjectStore((s) => s.openedSite);
  return opened && <Bar key={`${opened.level}|${opened.key}`} opened={opened} readOnly={readOnly} />;
}

function Bar({ opened, readOnly }: { opened: { level: Parameters<typeof useSites>[0]; key: string; name: string }; readOnly: boolean }) {
  const { plan, cards } = useSites(opened.level);
  const { openSite, closeSite, showSites, getDevice, focusObject, isShown, setDeviceLocation, asOneStep } = useProjectStore.getState();
  const [showOut, setShowOut] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const here = cards.find((c) => c.key === opened.key);
  const out = useMemo(() => linksOut(plan, useProjectStore.getState().linksAll(), opened.key), [plan, opened.key]);
  // Added while this site is open, and standing nowhere yet.
  const added: Device[] = (cards.find((c) => c.key === '')?.devices ?? []).filter((d) => opened.key !== '' && isShown(d.id));

  useEffect(() => {
    if (!showOut) return;
    const away = (e: Event) => !bar.current?.contains(e.target as Node) && setShowOut(false);
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [showOut]);

  return (
    <div
      ref={bar}
      className={styles.bar}
      role="region"
      aria-label={`${levelInfo(opened.level).one} shown`}
      data-canvas-chrome
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !showOut) return;
        e.stopPropagation();
        setShowOut(false);
      }}
    >
      <button type="button" onClick={() => showSites(opened.level)}>
        All {levelInfo(opened.level).many.toLowerCase()}
      </button>
      <select
        aria-label="Site shown"
        value={here ? opened.key : 'gone'}
        onChange={(e) => openSite(opened.level, e.target.value)}
      >
        {!here && <option value="gone">{opened.name}</option>}
        {cards
          .filter((c) => c.devices.length > 0 || c.key === opened.key)
          .map((c) => (
            <option key={c.key} value={c.key}>
              {c.name}
            </option>
          ))}
      </select>
      {out.length > 0 && (
        <button type="button" aria-expanded={showOut} onClick={() => setShowOut(!showOut)}>
          {count(out.length, 'link')} to others
        </button>
      )}
      {!readOnly && added.length > 0 && here?.locationId && (
        <button
          type="button"
          className={styles.add}
          title="They have no place yet, so the overview counts them under none"
          onClick={() => asOneStep('Place devices', () => added.forEach((d) => setDeviceLocation(d.id, here.locationId)))}
        >
          Put {count(added.length, 'new device')} in {here.name}
        </button>
      )}
      <button type="button" onClick={closeSite} title="Show the whole design again">
        <NexIcon name="close" size={12} /> Show everything
      </button>
      {showOut && (
        <ul className={styles.out} aria-label="Links to other sites">
          {out.map(({ link, here: from, there, site }) => (
            <li key={link.id}>
              <button
                type="button"
                onClick={() => {
                  setShowOut(false);
                  if (openSite(opened.level, site)) focusObject(there);
                }}
              >
                <span>
                  {getDevice(from)?.name || 'Unnamed'} to {getDevice(there)?.name || 'Unnamed'}
                </span>
                <small>{[cards.find((c) => c.key === site)?.name, link.name, link.bandwidth].filter(Boolean).join(' · ')}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
