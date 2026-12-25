/** Looking after rooms: the list of all of them, the details of one, deleting it, and picking one. */
import { useId, useMemo, useState } from 'react';
import { descendantIds } from '@/model/location';
import { useProjectStore } from '@/store/projectStore';
import { useModalDialog } from '@/ui/dialogs/useModalDialog';
import { NexIcon } from '@/ui/icons/NexIcon';
import { AreaPicker } from './AreaForms';
import { areaFacts, areaKey, count, factLines, farLabel, groupRuns, NO_AREA, placeName, runsOut, type AreaIndex, type RackArea } from './areas';
import { ROOM_COLORS } from './roomMarks';
import { besideRacks, roomContents, someNames, type RoomContents } from './rooms';
import styles from './RackDesigner.module.css';
import own from './AreaForms.module.css';

const store = () => useProjectStore.getState();

/** What a room can be asked to do, wherever it is asked from. */
export interface RoomActions {
  /** Show its details. */
  open: (area: RackArea) => void;
  addRack: (areaId: string | null) => void;
  alone: (area: RackArea | null) => void;
  duplicate: (area: RackArea) => void;
  merge: (area: RackArea) => void;
  remove: (area: RackArea) => void;
  menu: (area: RackArea, x: number, y: number) => void;
  openRack: (rackId: string) => void;
}

/** Rooms to find one among: with this many, there is a field to filter them by. */
const MANY = 8;

/** Rooms whose name, building, note or racks have these words. */
export function filterRooms(areas: readonly RackArea[], text: string): RackArea[] {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...areas];
  return areas.filter((a) => {
    const all = [a.name, a.within, a.note, ...a.racks.map((r) => r.name)].join('\n').toLowerCase();
    return words.every((w) => all.includes(w));
  });
}

/** Every room with what it holds, each with its menu. */
export function RoomsList({ index, openKey, aloneKey, actions, onNew }: {
  index: AreaIndex;
  openKey: string | null;
  aloneKey: string | null;
  actions: RoomActions;
  onNew: () => void;
}) {
  const rev = useProjectStore((s) => s.rev);
  const [text, setText] = useState('');
  const facts = useMemo(() => {
    void rev;
    const [devices, cables] = [store().devicesAll(), store().rackCablesAll()];
    return new Map(index.areas.map((a) => [a, areaFacts(index, a, devices, cables)]));
  }, [index, rev]);
  const shown = filterRooms(index.areas, text);
  return (
    <div className={own.list}>
      {index.areas.length === 0 && (
        <p className={own.hint}>There are no rooms yet. Make one for each place that has racks, and drag the racks into them.</p>
      )}
      {index.areas.length > MANY && (
        <input className={own.filter} type="search" value={text} placeholder={`Find one of ${index.areas.length} rooms…`} aria-label="Find a room by its name, building, note or racks" onChange={(e) => setText(e.target.value)} />
      )}
      {text.trim() !== '' && <p className={own.hint} role="status">{shown.length === 0 ? 'No room has these words.' : `${shown.length} of ${index.areas.length}`}</p>}
      {shown.length > 0 && (
        <ul className={own.rooms} aria-label="All rooms">
          {shown.map((a) => (
            <li
              key={areaKey(a)}
              className={openKey === areaKey(a) ? own.open : undefined}
              onContextMenu={(e) => {
                e.preventDefault();
                actions.menu(a, e.clientX, e.clientY);
              }}
            >
              <button type="button" className={own.room} aria-expanded={openKey === areaKey(a)} onClick={() => actions.open(a)}>
                <span className={own.roomName}>
                  <i style={a.color ? { background: a.color } : undefined} aria-hidden="true" />
                  <b>{a.name}</b>
                  {aloneKey === areaKey(a) && <em>shown alone</em>}
                </span>
                {a.within && <small>In {a.within}</small>}
                <span className={own.facts}>{factLines(facts.get(a)!).join(' · ')}</span>
                {a.note && <span className={own.noteLine}>{a.note}</span>}
              </button>
              <button type="button" className={own.icon} aria-label={a.id === null ? 'Add a rack without a room' : `Add a rack to ${a.name}`} title="Add a rack here" onClick={() => actions.addRack(a.id)}>
                <NexIcon name="plus" size={14} />
              </button>
              <button
                type="button"
                className={own.icon}
                aria-haspopup="menu"
                aria-label={`More for ${a.name}`}
                title="More: rename, move, duplicate, delete"
                onClick={(e) => {
                  const b = e.currentTarget.getBoundingClientRect();
                  actions.menu(a, b.left, b.bottom + 4);
                }}
              >
                ⋯
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className={styles.btn} onClick={onNew}>New room…</button>
    </div>
  );
}

/** One room: its name, place, colour and note to change, and all that is in it. */
export function RoomDetails({ area, index, alone, actions, onClose }: {
  area: RackArea;
  index: AreaIndex;
  alone: boolean;
  actions: RoomActions;
  onClose: () => void;
}) {
  const uid = useId();
  useProjectStore((s) => s.rev);
  const place = store().locationsAll().find((l) => l.id === area.id);
  const [devices, cables] = [store().devicesAll(), store().rackCablesAll()];
  const facts = areaFacts(index, area, devices, cables);
  const runs = groupRuns(index, area, runsOut(index, new Set(area.racks.map((r) => r.id)), devices, cables));
  const named = index.areas.filter((a) => a.id !== null);
  const at = named.indexOf(area);
  const beside = place ? besideRacks(contentsOf(place.id)) : [];
  return (
    <div className={styles.inspectorPane}>
      {place ? (
        <>
          <div className={styles.field}>
            <label htmlFor={`${uid}-name`}>Room name</label>
            <input
              id={`${uid}-name`}
              value={place.name}
              onChange={(e) => store().updateLocation(place.id, { name: place.name }, { name: e.target.value })}
              onBlur={() => store().endEdit()}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor={`${uid}-in`}>Inside</label>
            <AreaPicker
              id={`${uid}-in`}
              building
              value={place.parentId ?? null}
              none="Nothing, it stands alone"
              without={new Set([place.id, ...descendantIds(store().locationsAll(), place.id)])}
              onPick={(to) => {
                if ('id' in to) store().reparentLocation(place.id, to.id ?? undefined);
                else store().asOneStep('Move room', () => store().reparentLocation(place.id, store().addLocation(to.name, 'building', place.parentId)));
              }}
            />
          </div>
          <div className={own.colors} role="group" aria-label={`Color of ${area.name}`}>
            <button type="button" className={own.noColor} aria-pressed={!area.color} aria-label="No color" title="No color" onClick={() => store().setRoomColor(place.id, undefined)} />
            {ROOM_COLORS.map(([hex, name]) => (
              <button key={hex} type="button" aria-pressed={area.color === hex} aria-label={name} title={name} style={{ background: hex }} onClick={() => store().setRoomColor(place.id, hex)} />
            ))}
          </div>
          <div className={styles.field}>
            <label htmlFor={`${uid}-note`}>Note</label>
            <textarea
              id={`${uid}-note`}
              rows={2}
              placeholder="The key, the hours, the way there"
              value={place.notes ?? ''}
              onChange={(e) => store().updateLocation(place.id, { notes: place.notes }, { notes: e.target.value || undefined })}
              onBlur={() => store().endEdit()}
            />
          </div>
        </>
      ) : (
        <p className={own.hint}>These racks have no room yet. Drag them into one by their names, or make one for them.</p>
      )}
      <p className={own.facts}>{factLines(facts).join(' · ')}</p>
      {beside.length > 0 && <p className={own.hint}>Also here: {beside.join('; ')}.</p>}
      {area.racks.length > 0 ? (
        <ul className={own.rackList} aria-label={`Racks in ${area.name}`}>
          {area.racks.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => actions.openRack(r.id)}>
                {r.name || 'Unnamed rack'} <small>{[`${r.ruHeight}U`, area.rows.find((x) => x.racks.includes(r))?.name].filter(Boolean).join(', ')}</small>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className={own.hint}>Add a rack, drag one here by its name, or drop gear from the library on the room.</p>
      )}
      {runs.length > 0 && <p className={own.hint}>Cables to other rooms: {runs.map((g) => `${g.runs.length} to ${farLabel(g)}`).join(', ')}.</p>}
      <div className={styles.rowBtns}>
        <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => actions.addRack(area.id)}>Add a rack…</button>
        <button type="button" className={styles.btn} aria-pressed={alone} onClick={() => actions.alone(alone ? null : area)}>{alone ? 'Show all rooms' : 'Look at it alone'}</button>
        {place && named.length > 1 && (
          <>
            <button type="button" className={styles.btn} disabled={at === 0} aria-label={`Move ${area.name} left along the row`} title="Move left along the row" onClick={() => store().moveArea(place.id, at - 1)}>◀</button>
            <button type="button" className={styles.btn} disabled={at === named.length - 1} aria-label={`Move ${area.name} right along the row`} title="Move right along the row" onClick={() => store().moveArea(place.id, at + 1)}>▶</button>
          </>
        )}
        {place && (
          <>
            <button type="button" className={styles.btn} onClick={() => actions.duplicate(area)}>Duplicate</button>
            {named.length > 1 && <button type="button" className={styles.btn} onClick={() => actions.merge(area)}>Merge into…</button>}
            <button type="button" className={styles.btn} onClick={() => actions.remove(area)}>Delete room…</button>
          </>
        )}
        <button type="button" className={styles.btn} onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

export function contentsOf(roomId: string): RoomContents {
  const s = store();
  return roomContents({ locations: s.locationsAll(), racks: s.racksAll(), devices: s.devicesAll(), rackCables: s.rackCablesAll(), links: s.linksAll() }, roomId);
}

/** Whether deleting this room needs no question: nothing at all is in it. */
export const isBare = (c: RoomContents): boolean => c.racks.length + c.rows.length + c.places.length + c.devices.length === 0;

/** Rooms that this one's racks could go to: any but itself and those inside it. */
function otherRooms(index: AreaIndex, roomId: string): RackArea[] {
  const inside = descendantIds(store().locationsAll(), roomId);
  return index.areas.filter((a) => a.id !== null && a.id !== roomId && !inside.has(a.id));
}

const roomLabel = (a: RackArea): string => (a.within ? `${a.name} (${a.within})` : a.name);

/** Delete a room that holds something: says what, and asks what becomes of the racks. */
export function DeleteRoomDialog({ area, index, onDelete, onClose }: {
  area: RackArea;
  index: AreaIndex;
  onDelete: (racks: 'keep' | 'delete' | { to: string }) => void;
  onClose: () => void;
}) {
  const { titleId, dialogProps } = useModalDialog(onClose);
  const uid = useId();
  const [how, setHow] = useState<'keep' | 'move' | 'delete'>('keep');
  const others = otherRooms(index, area.id!);
  const [to, setTo] = useState(others[0]?.id ?? '');
  const has = contentsOf(area.id!);
  const place = store().locationsAll().find((l) => l.id === area.id);
  const around = store().locationsAll().find((l) => l.id === place?.parentId);
  const n = has.racks.length;
  const them = n === 1 ? 'the rack' : `the ${n} racks`;
  const beside = besideRacks(has);
  const taken = [
    count(n, 'rack'),
    ...(has.gear.length ? [count(has.gear.length, 'device')] : []),
    ...(has.cables ? [count(has.cables, 'cable')] : []),
    ...(has.links ? [`${count(has.links, 'connection')} on the network diagram`] : []),
  ];
  const locked = has.gear.length - store().deletable(has.gear.map((d) => d.id)).deviceIds.length;
  const choice = (value: typeof how, label: string, more?: string) => (
    <label className={own.choice}>
      <input type="radio" name={`${uid}-how`} checked={how === value} onChange={() => setHow(value)} />
      <span>{label}{more && <small>{more}</small>}</span>
    </label>
  );
  return (
    <div className={styles.overlay} onClick={onClose}>
      <div {...dialogProps} className={styles.dialog} onClick={(e) => e.stopPropagation()}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onDelete(how === 'move' && n > 0 ? { to } : n > 0 && how === 'delete' ? 'delete' : 'keep');
          }}
        >
          <div className={`${styles.dhead} ${own.head}`}>
            <span id={titleId}>Delete {area.name}?</span>
            <button type="button" className={own.close} onClick={onClose} aria-label="Close"><NexIcon name="close" size={15} /></button>
          </div>
          <div className={styles.dbody}>
            {n > 0 && (
              <fieldset className={own.choices}>
                <legend>{n === 1 ? `${has.racks[0]!.name || 'A rack'} is in it.` : `${count(n, 'rack')} are in it.`}</legend>
                {choice('keep', `Keep ${them}, without a room`)}
                {others.length > 0 && choice('move', `Move ${them} to another room`)}
                {how === 'move' && (
                  <select aria-label="Room to move to" value={to} onChange={(e) => setTo(e.target.value)}>
                    {others.map((a) => <option key={a.id} value={a.id!}>{roomLabel(a)}</option>)}
                  </select>
                )}
                {choice('delete', `Delete ${them} too, with everything in ${n === 1 ? 'it' : 'them'}`,
                  `${taken.length > 1 ? `${taken.slice(0, -1).join(', ')} and ${taken[taken.length - 1]}` : taken[0]}.${locked ? ` ${count(locked, 'locked device stays', 'locked devices stay')}, under Unplaced gear.` : ''}`)}
              </fieldset>
            )}
            {beside.length > 0 && (
              <p className={own.hint}>
                Also here: {beside.join('; ')}. {how === 'move' && n > 0 ? 'They go to the other room too.' : around ? `They stay, in ${placeName(around)}.` : 'They stay, without a place.'}
              </p>
            )}
            {has.rows.length > 0 && !(how === 'move' && n > 0) && (
              <p className={own.hint}>{someNames(has.rows.map(placeName))} {has.rows.length === 1 ? 'is a row of this room and goes' : 'are rows of this room and go'} with it.</p>
            )}
            <p className={own.hint}>Undo brings all of it back.</p>
          </div>
          <div className={styles.dfoot}>
            <button type="button" className={styles.btn} onClick={onClose}>Cancel</button>
            <button type="submit" className={`${styles.btn} ${styles.primary}`}>
              {how === 'delete' && n > 0 ? `Delete room and ${count(n, 'rack')}` : 'Delete room'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** Pick one of the rooms there are, by a click or by typing part of its name. */
export function PickRoomDialog({ title, hint, index, without, noRoom, onPick, onNew, onClose }: {
  title: string;
  hint?: string;
  index: AreaIndex;
  /** A room that is no choice, with those inside it. */
  without?: string;
  /** Offer no room at all, too. */
  noRoom?: boolean;
  onPick: (roomId: string | null) => void;
  onNew?: () => void;
  onClose: () => void;
}) {
  const { titleId, dialogProps } = useModalDialog(onClose);
  const [text, setText] = useState('');
  const rooms = without ? otherRooms(index, without) : index.areas.filter((a) => a.id !== null);
  const shown = filterRooms(rooms, text);
  return (
    <div className={styles.overlay} onClick={onClose}>
      <div {...dialogProps} className={styles.dialog} onClick={(e) => e.stopPropagation()}>
        <div className={`${styles.dhead} ${own.head}`}>
          <span id={titleId}>{title}</span>
          <button type="button" className={own.close} onClick={onClose} aria-label="Close"><NexIcon name="close" size={15} /></button>
        </div>
        <form
          className={styles.dbody}
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim() && shown[0]) onPick(shown[0].id);
          }}
        >
          {hint && <p className={own.hint}>{hint}</p>}
          {rooms.length > MANY && (
            <input className={own.filter} type="search" autoFocus value={text} placeholder={`Find one of ${rooms.length} rooms…`} aria-label="Find a room by its name, building, note or racks" onChange={(e) => setText(e.target.value)} />
          )}
          <div className={own.pickList}>
            {shown.map((a) => (
              <button key={a.id} type="button" onClick={() => onPick(a.id)}>
                <i style={a.color ? { background: a.color } : undefined} aria-hidden="true" />
                <b>{a.name}</b>
                <small>{[a.within, a.racks.length ? count(a.racks.length, 'rack') : 'no racks yet'].filter(Boolean).join(' · ')}</small>
              </button>
            ))}
            {shown.length === 0 && <p className={own.hint} role="status">{rooms.length === 0 ? 'There is no other room yet.' : 'No room has these words.'}</p>}
            {noRoom && !text && <button type="button" onClick={() => onPick(null)}><i aria-hidden="true" /><b>{NO_AREA}</b><small>stand without one</small></button>}
          </div>
        </form>
        <div className={styles.dfoot}>
          {onNew && <button type="button" className={styles.btn} style={{ marginRight: 'auto' }} onClick={onNew}>New room…</button>}
          <button type="button" className={styles.btn} onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
