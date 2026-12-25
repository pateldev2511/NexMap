/** Adding racks and making a room: what the Rack Designer asks about places. */
import { useId, useState, type FormEvent } from 'react';
import { useProjectStore } from '@/store/projectStore';
import { flattenTree } from '@/model/location';
import type { Rack } from '@/model/types';
import { NexIcon } from '@/ui/icons/NexIcon';
import { useModalDialog } from '@/ui/dialogs/useModalDialog';
import type { RoomChoice } from '@/store/projectStore';
import { NO_AREA, placeName, type AreaIndex } from './areas';
import { nameSequence } from './rooms';
import { RACK_TIERS, templateById, templatesByTier, TIER_LABEL, type RackTemplate } from './rackTemplates';
import { FLOOR_PRESETS, rackFieldsFromPreset, WALL_PRESETS, type RackPreset } from './rackTypes';
import { rackName } from './rackProject';
import styles from './RackDesigner.module.css';
import own from './AreaForms.module.css';

const NEW = 'new:';

/** The most racks to add at once. */
export const MAX_AT_ONCE = 40;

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
 * Pick a room, or make and name one on the spot. `onPick` gets a place's id, null for none, or
 * the name of a new one. With `building`, it is for what the room is inside.
 */
export function AreaPicker({ id, value, none, suggest = '', building = false, without, onPick }: {
  id: string;
  value: string | null;
  none: string;
  /** What a new one is called to start with. */
  suggest?: string;
  building?: boolean;
  /** Places that can't be chosen. */
  without?: ReadonlySet<string>;
  onPick: (to: RoomChoice) => void;
}) {
  const choices = useAreaChoices().filter((c) => !without?.has(c.id));
  const what = building ? 'building' : 'room';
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
          placeholder={building ? 'Such as Head office' : 'Such as Server room'}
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
        <button type="button" className={styles.btn} disabled={!naming.trim()} onClick={make}>Make {what}</button>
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
      <option value={NEW}>New {what}…</option>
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

export interface NewRacks {
  name: string;
  count: number;
  fields: Partial<Rack>;
  template?: RackTemplate;
}

/** Add racks: floor or wall first, then the size, or a ready-made one, and where they go. */
export function AddRackDialog({ areaId, gear, onAdd, onClose }: {
  /** The room being looked at, to start from. */
  areaId: string | null;
  /** Library gear that waits for this rack. */
  gear?: string;
  onAdd: (racks: NewRacks, room: RoomChoice) => void;
  onClose: () => void;
}) {
  const { titleId, dialogProps } = useModalDialog(onClose);
  const uid = useId();
  const [wall, setWall] = useState(false);
  const [picked, setPicked] = useState({ floor: FLOOR_PRESETS[0]!.id, wall: 'wall-9u' });
  const [ready, setReady] = useState('');
  const [name, setName] = useState('');
  const [many, setMany] = useState('1');
  const [area, setArea] = useState<RoomChoice>({ id: areaId });
  const presets = wall ? WALL_PRESETS : FLOOR_PRESETS;
  const preset = presets.find((p) => p.id === picked[wall ? 'wall' : 'floor'])!;
  const template = ready ? templateById(ready) : undefined;
  const count = Math.max(1, Math.min(MAX_AT_ONCE, Math.round(Number(many)) || 1));
  const usual = template ? template.racks[0]!.name : rackName(preset);
  const names = nameSequence(name.trim() || usual, count, useProjectStore.getState().racksAll());
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onAdd({ name: names[0]!, count, fields: rackFieldsFromPreset(preset), ...(template ? { template } : {}) }, 'name' in area && !area.name.trim() ? { id: areaId } : area);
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
          {gear && <p className={own.hint}>There is no rack in this room yet. Add one, and the {gear} goes in it.</p>}
          <div className={styles.field}>
            <label htmlFor={`${uid}-room`}>Room</label>
            {'name' in area ? (
              <span className={own.naming}>
                <input id={`${uid}-room`} value={area.name} onChange={(e) => setArea({ name: e.target.value })} />
                <button type="button" className={styles.btn} onClick={() => setArea({ id: areaId })}>Choose</button>
              </span>
            ) : (
              <AreaPicker id={`${uid}-room`} value={area.id} none={NO_AREA} onPick={setArea} />
            )}
          </div>
          <div className={styles.field}>
            <label htmlFor={`${uid}-ready`}>What is in it</label>
            <select id={`${uid}-ready`} value={ready} onChange={(e) => setReady(e.target.value)}>
              <option value="">Nothing yet, an empty rack</option>
              {RACK_TIERS.filter((t) => t !== 'site').map((tier) => (
                <optgroup key={tier} label={`Ready-made: ${TIER_LABEL[tier]}`}>
                  {templatesByTier(tier).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                </optgroup>
              ))}
            </select>
            {template && <small className={own.hint}>{template.hint}</small>}
          </div>
          {!template && (
            <>
              <StandChoice wall={wall} onChange={setWall} label="Floor or wall" />
              <PresetCards presets={presets} picked={preset.id} onPick={(id) => setPicked((p) => ({ ...p, [wall ? 'wall' : 'floor']: id }))} />
            </>
          )}
          <div className={own.nameAndCount}>
            <div className={styles.field}>
              <label htmlFor={`${uid}-name`}>Name</label>
              <input id={`${uid}-name`} value={name} placeholder={usual} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className={styles.field}>
              <label htmlFor={`${uid}-count`}>How many</label>
              <input id={`${uid}-count`} type="number" inputMode="numeric" min={1} max={MAX_AT_ONCE} value={many} onChange={(e) => setMany(e.target.value)} onBlur={() => setMany(String(count))} />
            </div>
          </div>
          {count > 1 && <p className={own.hint} role="status">{count > 3 ? `${names[0]}, ${names[1]} … ${names[count - 1]}` : names.join(', ')}</p>}
        </div>
        <div className={styles.dfoot}>
          <button type="button" className={styles.btn} onClick={onClose}>Cancel</button>
          <button type="submit" className={`${styles.btn} ${styles.primary}`}>{count > 1 ? `Add ${count} racks` : 'Add rack'}</button>
        </div>
      </form>
      </div>
    </div>
  );
}

/** Make a room: a name is enough. */
export function NewAreaDialog({ index, rackIds, insideId, onMake, onClose }: {
  index: AreaIndex;
  /** Racks to put in it, already ticked. */
  rackIds: readonly string[];
  /** Where it is, to start with: what the racks' room is in. */
  insideId?: string;
  onMake: (name: string, opts: { parentId?: string; parentName?: string; rackIds: string[] }) => void;
  onClose: () => void;
}) {
  const { titleId, dialogProps } = useModalDialog(onClose);
  const uid = useId();
  const [name, setName] = useState('');
  const [inside, setInside] = useState<RoomChoice>({ id: insideId ?? null });
  const [ticked, setTicked] = useState(() => new Set(rackIds));
  const twin = index.areas.find((a) => a.id !== null && a.name.toLowerCase() === name.trim().toLowerCase());
  // Racks that have a room are in the way here, unless one was brought along.
  const free = index.racks.filter((r) => ticked.has(r.id) || rackIds.includes(r.id) || (index.areaOf(r.id)?.id ?? null) === null);
  return (
    <div className={styles.overlay} onClick={onClose}>
      <div {...dialogProps} className={styles.dialog} onClick={(e) => e.stopPropagation()}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          const where = 'name' in inside ? { parentName: inside.name } : inside.id ? { parentId: inside.id } : {};
          onMake(name, { ...where, rackIds: index.racks.filter((r) => ticked.has(r.id)).map((r) => r.id) });
        }}
      >
        <div className={`${styles.dhead} ${own.head}`}>
          <span id={titleId}>New room</span>
          <button type="button" className={own.close} onClick={onClose} aria-label="Close"><NexIcon name="close" size={15} /></button>
        </div>
        <div className={styles.dbody}>
          <p className={own.hint}>A place with racks in it, such as the server room or reception. A corner of a room or a whole floor is fine too.</p>
          <div className={styles.field}>
            <label htmlFor={`${uid}-name`}>Name</label>
            <input id={`${uid}-name`} autoFocus value={name} placeholder="Server room" onChange={(e) => setName(e.target.value)} />
            {twin && <small className={own.hint} role="status">There is a room called {twin.name} already{twin.within ? `, in ${twin.within}` : ''}.</small>}
          </div>
          <div className={styles.field}>
            <label htmlFor={`${uid}-in`}>Inside</label>
            {'name' in inside ? (
              <span className={own.naming}>
                <input id={`${uid}-in`} value={inside.name} onChange={(e) => setInside({ name: e.target.value })} />
                <button type="button" className={styles.btn} onClick={() => setInside({ id: null })}>Choose</button>
              </span>
            ) : (
              <AreaPicker id={`${uid}-in`} building value={inside.id} none="Nothing, it stands alone" onPick={setInside} />
            )}
          </div>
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
            index.racks.length > 0 && <p className={own.hint}>Every rack has a room. Add a rack to the new one, or drag one into it by its name.</p>
          )}
        </div>
        <div className={styles.dfoot}>
          <button type="button" className={styles.btn} onClick={onClose}>Cancel</button>
          <button type="submit" className={`${styles.btn} ${styles.primary}`} disabled={!name.trim()}>Make room</button>
        </div>
      </form>
      </div>
    </div>
  );
}
