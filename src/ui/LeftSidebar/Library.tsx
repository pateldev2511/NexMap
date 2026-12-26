import { useMemo, useState } from 'react';
import type { DeviceType } from '@/model/types';
import { DeviceThumb } from '@/canvas/DeviceSprite';
import { BlueprintIcon } from '@/canvas/BlueprintIcon';
import { useProjectStore, type Projection } from '@/store/projectStore';
import { playFx } from '@/fx/fx';
import { defaultDeviceName } from '@/model/schema';
import { NexIcon } from '@/ui/icons/NexIcon';
import { GROUPS, WORDS } from './libraryGroups';
import styles from './Library.module.css';

/** Put one in the middle of what's on screen, connected to nothing. */
function addToView(type: DeviceType) {
  const s = useProjectStore.getState();
  if (s.flowMode) return;
  s.summonDevice(type, { connect: false });
  playFx('place');
}

function LibraryItem({ type, projection }: { type: DeviceType; projection: Projection }) {
  return (
    <div
      className={styles.item}
      draggable
      role="button"
      tabIndex={0}
      data-library-item={type}
      onClick={() => addToView(type)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        e.stopPropagation();
        addToView(type);
      }}
      onDragStart={(e) => {
        e.dataTransfer.setData('application/nexmap-device', type);
        e.dataTransfer.effectAllowed = 'copy';
      }}
      title={`Click or drag to add ${defaultDeviceName(type)}`}
    >
      <span className={styles.swatch}>
        {/* Same view as the canvas it will land on. */}
        {projection === 'blueprint' ? (
          <svg width="72" height="50" viewBox="0 0 34 26" aria-hidden="true">
            <BlueprintIcon type={type} cx={17} cy={13} size={22} ink="currentColor" />
          </svg>
        ) : (
          <DeviceThumb type={type} view={projection === 'iso' ? 'iso' : 'hero'} width={72} height={50} />
        )}
      </span>
      <span className={styles.itemLabel}>{defaultDeviceName(type)}</span>
    </div>
  );
}

/**
 * Object library (design review DA-DES-1.2). Category accordions with a "Common"
 * group expanded by default so a new user isn't hit with ~45 items at once. Items
 * drag onto the canvas (HTML5 DnD); the canvas creates a snapped, selected device.
 */
export function Library() {
  const projection = useProjectStore((s) => s.projection);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Set<string>>(
    () => new Set(GROUPS.filter((g) => g.defaultOpen).map((g) => g.name)),
  );

  const q = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!q) return GROUPS;
    return GROUPS.map((g) => ({
      ...g,
      types: g.types.filter((t) => `${defaultDeviceName(t)}|${t.replace(/-/g, ' ')}|${t}|${WORDS[t] ?? ''}`.toLowerCase().includes(q)),
    })).filter((g) => g.types.length > 0);
  }, [q]);

  const toggle = (name: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  return (
    <div className={styles.library}>
      <input
        className={styles.search}
        placeholder="Search components"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="Search components"
      />
      <div className={styles.scroll}>
        {filtered.length === 0 && (
          <div className={styles.empty}>
            No components match “{query}”. Try a different term.
          </div>
        )}
        {filtered.map((g) => {
          const isOpen = q.length > 0 || open.has(g.name);
          return (
            <div key={g.name} className={styles.group}>
              <button className={styles.groupHeader} onClick={() => toggle(g.name)}>
                <span>{g.name}</span>
                <NexIcon name={isOpen ? 'chevron-down' : 'chevron-up'} />
              </button>
              {isOpen && (
                <div className={styles.grid}>
                  {g.types.map((t) => (
                    <LibraryItem key={t} type={t} projection={projection} />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
