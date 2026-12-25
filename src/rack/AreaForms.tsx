/** Adding a rack, making an area, and the list of areas: what the Rack Designer asks about places. */
import { useId, useMemo, useState, type FormEvent } from 'react';
import { useProjectStore } from '@/store/projectStore';
import { flattenTree } from '@/model/location';
import type { Rack } from '@/model/types';
import { NexIcon } from '@/ui/icons/NexIcon';
import { useModalDialog } from '@/ui/dialogs/useModalDialog';
import { PlaceSelect } from '@/ui/PlaceSelect';
import { areaFacts, areaKey, factLines, NO_AREA, placeName, type AreaIndex, type RackArea } from './areas';
import { FLOOR_PRESETS, rackFieldsFromPreset, WALL_PRESETS, type RackPreset } from './rackTypes';
import { rackName } from './rackProject';
import styles from './RackDesigner.module.css';
import own from './AreaForms.module.css';

const NEW = 'new:';

/** Every place, indented under the one it is in: any of them can hold racks. */
function useAreaChoices() {
  useProjectStore((s) => s.rev);
  const locations = useProjectStore.getState().locationsAll();
  return flattenTree(locations).map(({ location, depth }) => ({
    id: location.id,
    label: `${'  '.repeat(depth)}${placeName(location)}`,
  }));
}

/**
 * Pick an area, or make and name one on the spot. `onPick` gets an area's id, null for none, or
 * the name of a new one.
 */
export function AreaPicker({ id, value, none, suggest = '', onPick }: {
  id: string;
  value: string | null;
  none: string;
  /** What a new area is called to start with. */
  suggest?: string;
  onPick: (to: { id: string | null } | { name: string }) => void;
}) {
  const choices = useAreaChoices();
  const [naming, setNaming] = useState<string | null>(null);
  const known = value === null || choices.some((c) => c.id === value);
  const make = () => {
    const name = naming?.trim();
    if (name) onPick({ name });
    setNaming(null);
  };
  if (naming !== null) {
    return (
      <span className={own.naming}>
        <input
          id={id}
          autoFocus
          value={naming}
          placeholder="Such as Server room"
          onChange={(e) => setNaming(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              make();
            } else if (e.key === 'Escape') {
              e.stopPropagation();
              setNaming(null);
            }
          }}
        />
        <button type="button" className={styles.btn} disabled={!naming.trim()} onClick={make}>Make area</button>
        <button type="button" className={styles.btn} onClick={() => setNaming(null)}>Cancel</button>
      </span>
    );
  }
  return (
    <select
      id={id}
      value={value ?? ''}
      onChange={(e) => {
        if (e.target.value === NEW) setNaming(suggest);
        else onPick({ id: e.target.value || null });
      }}
    >
      <option value="">{none}</option>
      {!known && <option value={value ?? ''}>A place that no longer exists</option>}
      {choices.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
      <option value={NEW}>New area…</option>
    </select>
  );
}

/** Floor or wall: two pictures and a word, one always chosen. */
export function StandChoice({ wall, onChange, label }: { wall: boolean; onChange: (wall: boolean) => void; label: string }) {
  return (
    <div className={own.stand} role="radiogroup" aria-label={label}>
      {([[false, 'On the floor'], [true, 'On a wall']] as const).map(([w, text]) => (
        <button
          key={text}
          type="button"
          role="radio"
          aria-checked={wall === w}
          tabIndex={wall === w ? 0 : -1}
          onClick={() => onChange(w)}
          onKeyDown={(e) => {
            if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) return;
            e.preventDefault();
            onChange(!w);
            const group = e.currentTarget.parentElement;
            window.setTimeout(() => group?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus(), 0);
          }}
        >
          <svg viewBox="0 0 44 34" aria-hidden="true">
            <path d="M2 31.5h40" className={own.ground} />
            {w ? <path d="M7 3v28.5M7 8h4M7 15h4" className={own.ground} /> : null}
            <rect x={w ? 11 : 14} y={w ? 5 : 3} width="18" height={w ? 13 : 28} rx="2" className={own.box} />
            {(w ? [9, 13] : [8, 13, 18, 23]).map((y) => <path key={y} d={`M${w ? 14 : 17} ${y}h12`} className={own.shelf} />)}
          </svg>
          {text}
        </button>
      ))}
    </div>
  );
}

function PresetCards({ presets, picked, onPick }: { presets: readonly RackPreset[]; picked: string; onPick: (id: string) => void }) {
  return (
    <div className={own.sizes} role="group" aria-label="Size">
      {presets.map((p) => {
        const [size, ...rest] = p.label.split(' · ');
        return (
          <button key={p.id} type="button" aria-pressed={picked === p.id} onClick={() => onPick(p.id)}>
            <b>{size}</b>
            <span>{rest.join(' · ')}</span>
            <small>{p.hint}</small>
          </button>
        );
      })}
    </div>
  );
}

/** Add a rack: floor or wall first, then its size and where it is. */
export function AddRackDialog({ areaId, onAdd, onClose }: {
  /** The area being looked at, to start from. */
  areaId: string | null;
  onAdd: (name: string, fields: Partial<Rack>, area: { id: string | null } | { name: string }) => void;
  onClose: () => void;
}) {
  const { titleId, dialogProps } = useModalDialog(onClose);
  const uid = useId();
  const [wall, setWall] = useState(false);
  const [picked, setPicked] = useState({ floor: FLOOR_PRESETS[0]!.id, wall: 'wall-9u' });
  const [name, setName] = useState('');
  const [area, setArea] = useState<{ id: string | null } | { name: string }>({ id: areaId });
  const presets = wall ? WALL_PRESETS : FLOOR_PRESETS;
  const preset = presets.find((p) => p.id === picked[wall ? 'wall' : 'floor'])!;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onAdd(name.trim() || rackName(preset), rackFieldsFromPreset(preset), area);
  };
  return (
    <div className={styles.overlay} onClick={onClose}>
      <div {...dialogProps} className={`${styles.dialog} ${own.add}`} onClick={(e) => e.stopPropagation()}>
      <form onSubmit={submit}>
        <div className={`${styles.dhead} ${own.head}`}>
          <span id={titleId}>Add a rack</span>
          <button type="button" className={own.close} onClick={onClose} aria-label="Close"><NexIcon name="close" size={15} /></button>
        </div>
        <div className={styles.dbody}>
          <StandChoice wall={wall} onChange={setWall} label="Floor or wall" />
          <PresetCards presets={presets} picked={preset.id} onPick={(id) => setPicked((p) => ({ ...p, [wall ? 'wall' : 'floor']: id }))} />
          <div className={styles.limitPair}>
            <div className={styles.field}>
              <label htmlFor={`${uid}-name`}>Name</label>
              <input id={`${uid}-name`} value={name} placeholder={rackName(preset)} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className={styles.field}>
              <label htmlFor={`${uid}-area`}>Area</label>
              {'name' in area ? (
                <span className={own.naming}>
                  <input id={`${uid}-area`} value={area.name} onChange={(e) => setArea({ name: e.target.value })} />
                  <button type="button" className={styles.btn} onClick={() => setArea({ id: areaId })}>Choose</button>
                </span>
              ) : (
                <AreaPicker id={`${uid}-area`} value={area.id} none={NO_AREA} onPick={setArea} />
              )}
            </div>
          </div>
        </div>
        <div className={styles.dfoot}>
          <button type="button" className={styles.btn} onClick={onClose}>Cancel</button>
          <button type="submit" className={`${styles.btn} ${styles.primary}`}>Add rack</button>
        </div>
      </form>
      </div>
    </div>
  );
}

/** Make an area: a name is enough. */
export function NewAreaDialog({ index, rackIds, onMake, onClose }: {
  index: AreaIndex;
  /** Racks to put in it, already ticked. */
  rackIds: readonly string[];
  onMake: (name: string, opts: { parentId?: string; rackIds: string[] }) => void;
  onClose: () => void;
}) {
  const { titleId, dialogProps } = useModalDialog(onClose);
  const uid = useId();
  const [name, setName] = useState('');
  const [inside, setInside] = useState<string | undefined>();
  const [ticked, setTicked] = useState(() => new Set(rackIds));
  const places = useProjectStore.getState().locationsAll();
  // Racks that have an area are in the way here, unless one was brought along.
  const free = index.racks.filter((r) => ticked.has(r.id) || rackIds.includes(r.id) || (index.areaOf(r.id)?.id ?? null) === null);
  return (
    <div className={styles.overlay} onClick={onClose}>
      <div {...dialogProps} className={styles.dialog} onClick={(e) => e.stopPropagation()}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onMake(name, { ...(inside ? { parentId: inside } : {}), rackIds: [...ticked] });
        }}
      >
        <div className={`${styles.dhead} ${own.head}`}>
          <span id={titleId}>New area</span>
          <button type="button" className={own.close} onClick={onClose} aria-label="Close"><NexIcon name="close" size={15} /></button>
        </div>
        <div className={styles.dbody}>
          <p className={own.hint}>An area is a room or a corner with racks in it, such as the server room or reception.</p>
          <div className={styles.field}>
            <label htmlFor={`${uid}-name`}>Name</label>
            <input id={`${uid}-name`} autoFocus value={name} placeholder="Server room" onChange={(e) => setName(e.target.value)} />
          </div>
          {places.length > 0 && (
            <div className={styles.field}>
              <label htmlFor={`${uid}-in`}>Inside</label>
              <PlaceSelect id={`${uid}-in`} value={inside} none="Nothing, it stands alone" onChange={setInside} />
            </div>
          )}
          {free.length > 0 ? (
            <fieldset className={own.racks}>
              <legend>Racks to put in it</legend>
              {free.map((r) => (
                <label key={r.id}>
                  <input
                    type="checkbox"
                    checked={ticked.has(r.id)}
                    onChange={(e) => {
                      const next = new Set(ticked);
                      if (e.target.checked) next.add(r.id);
                      else next.delete(r.id);
                      setTicked(next);
                    }}
                  />
                  {r.name || 'Unnamed rack'} <small>{r.ruHeight}U</small>
                </label>
              ))}
            </fieldset>
          ) : (
            index.racks.length > 0 && <p className={own.hint}>Every rack has an area. Drag one into the new area by its name once it is there.</p>
          )}
        </div>
        <div className={styles.dfoot}>
          <button type="button" className={styles.btn} onClick={onClose}>Cancel</button>
          <button type="submit" className={`${styles.btn} ${styles.primary}`} disabled={!name.trim()}>Make area</button>
        </div>
      </form>
      </div>
    </div>
  );
}

/** Every area with its name, its note and what it holds, to change by keyboard or on a phone. */
export function AreasList({ index, aloneId, onShow, onNew }: {
  index: AreaIndex;
  /** The area looked at alone; undefined when all are shown. */
  aloneId: string | null | undefined;
  onShow: (area: RackArea | null) => void;
  onNew: () => void;
}) {
  const rev = useProjectStore((s) => s.rev);
  const s = useProjectStore.getState;
  const facts = useMemo(() => {
    void rev;
    return index.areas.map((a) => areaFacts(index, a, s().devicesAll(), s().rackCablesAll()));
  }, [index, rev, s]);
  const named = index.areas.filter((a) => a.id !== null);
  return (
    <div className={own.list}>
      {index.areas.length === 0 && (
        <p className={own.hint}>There are no areas yet. Make one for each room that has racks, and drag the racks into them.</p>
      )}
      {index.areas.map((a, i) => {
        const place = s().locationsAll().find((l) => l.id === a.id);
        const at = named.indexOf(a);
        const shown = aloneId !== undefined && aloneId === a.id;
        return (
          <section key={areaKey(a)} className={own.item} aria-label={a.name}>
            <div className={own.itemHead}>
              {!place ? (
                <b>{a.name}</b>
              ) : (
                <input
                  aria-label={`Name of the area ${a.name}`}
                  value={place.name}
                  onChange={(e) => s().updateLocation(place.id, { name: place.name }, { name: e.target.value })}
                  onBlur={() => s().endEdit()}
                />
              )}
              {named.length > 1 && a.id !== null && a.racks.length > 0 && (
                <>
                  <button type="button" aria-label={`Move ${a.name} left along the row`} title="Move left along the row" disabled={at === 0} onClick={() => s().moveArea(a.id!, -1)}>◀</button>
                  <button type="button" aria-label={`Move ${a.name} right along the row`} title="Move right along the row" disabled={at === named.length - 1} onClick={() => s().moveArea(a.id!, 1)}>▶</button>
                </>
              )}
              <button
                type="button"
                aria-pressed={shown}
                aria-label={shown ? 'Show all areas' : `Look at ${a.name} alone`}
                title={shown ? 'Show all areas' : 'Look at it alone'}
                onClick={() => onShow(shown ? null : a)}
              >
                <NexIcon name={shown ? 'close' : 'zoom-selection'} size={13} />
              </button>
              {a.id !== null && (
                <button type="button" aria-label={`Remove the area ${a.name}`} title="Remove the area. Its racks stay." onClick={() => {
                  if (!s().removeArea(a.id!)) s().setFlash(`${a.name} is still under Locations, because something else is in it.`);
                }}>
                  <NexIcon name="trash" size={13} />
                </button>
              )}
            </div>
            {a.within && <small>In {a.within}</small>}
            <p>{factLines(facts[i]!).join(' · ')}</p>
            {place && (
              <textarea
                rows={2}
                className={own.note}
                aria-label={`Note about ${a.name}`}
                placeholder="Note: the key, the hours, the way there"
                value={place.notes ?? ''}
                onChange={(e) => s().updateLocation(place.id, { notes: place.notes }, { notes: e.target.value || undefined })}
                onBlur={() => s().endEdit()}
              />
            )}
          </section>
        );
      })}
      <button type="button" className={styles.btn} onClick={onNew}>New area…</button>
    </div>
  );
}
