import { useState } from 'react';
import { useProjectStore } from '@/store/projectStore';
import { clampRackUnits } from '@/model/schema';
import type { Rack } from '@/model/types';
import { announce } from '@/ui/announce';
import { positiveOrNone } from './numberField';
import { slotOf, topU } from './rackModel';
import { AreaPicker, StandChoice } from './AreaForms';
import { areaIdOf, NO_AREA } from './areas';
import { isOnWall, isOpenRack, rebuilt } from './wall';
import styles from './RackDesigner.module.css';

/** The focused rack itself: its name, size, place and limits, and deleting it. Shown when no gear is selected. */
export function RackSettings({ rack, onDelete }: { rack: Rack; onDelete: () => void }) {
  const { updateRack, endEdit, setRackLocation, addArea, devicesAll, locationsAll } = useProjectStore.getState();
  /** The height being typed: applied when it is finished, so that "42" is never 4 on the way. */
  const [height, setHeight] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  function commitHeight() {
    if (height === null) return;
    setHeight(null);
    if (height.trim() === '') return;
    // Gear at the top holds the rack up: a lower one would leave it hanging outside.
    const top = Math.max(
      1,
      ...devicesAll()
        .filter((d) => d.rackId === rack.id && d.ru != null && slotOf(d).mount !== 'rail')
        .map((d) => topU(slotOf(d))),
    );
    const wanted = clampRackUnits(height);
    const next = Math.max(wanted, top);
    const why = next > wanted ? `Gear reaches U${top}, so the rack can’t be lower than that.` : null;
    setNote(why);
    if (why) announce(why);
    if (next !== rack.ruHeight) updateRack(rack.id, { ruHeight: rack.ruHeight }, { ruHeight: next });
    endEdit();
  }

  // A new room starts where the rack's room is: in the same building.
  const home = locationsAll().find((l) => l.id === areaIdOf(locationsAll(), rack.locationId));
  const within = home?.parentId;

  /** Off the floor and onto a wall, or back; a cabinet, or an open frame. */
  function rebuild(to: { wall: boolean; open: boolean }) {
    const after = rebuilt(rack, to);
    const before = Object.fromEntries(Object.keys(after).map((k) => [k, rack[k as keyof Rack]])) as Partial<Rack>;
    if (Object.keys(after).length === 0) return;
    updateRack(rack.id, before, after);
    endEdit();
  }

  const amount = (key: 'depthMm' | 'maxWatts' | 'maxWeightKg', label: string) => (
    <div className={styles.field}>
      <label htmlFor={`rack-${key}`}>{label}</label>
      <input
        id={`rack-${key}`}
        type="number"
        min={0}
        placeholder="No limit"
        value={rack[key] ?? ''}
        onChange={(e) => updateRack(rack.id, { [key]: rack[key] }, { [key]: positiveOrNone(e.target.value) })}
        onBlur={endEdit}
      />
    </div>
  );
  return (
    <div className={styles.inspectorPane}>
      <div className={styles.field}>
        <label htmlFor="rack-name">Rack name</label>
        <input
          id="rack-name"
          value={rack.name}
          onChange={(e) => updateRack(rack.id, { name: rack.name }, { name: e.target.value })}
          onBlur={endEdit}
        />
      </div>
      <StandChoice wall={isOnWall(rack)} onChange={(wall) => rebuild({ wall, open: isOpenRack(rack) })} label="Floor or wall" />
      <div className={styles.field}>
        <label htmlFor="rack-build">How it is built</label>
        <select id="rack-build" value={isOpenRack(rack) ? 'open' : 'closed'} onChange={(e) => rebuild({ wall: isOnWall(rack), open: e.target.value === 'open' })}>
          <option value="closed">{isOnWall(rack) ? 'Wall cabinet' : 'Cabinet'}</option>
          <option value="open">{isOnWall(rack) ? 'Open wall frame' : 'Open two-post rack'}</option>
        </select>
      </div>
      <div className={styles.field}>
        <label htmlFor="rack-area">Room</label>
        <AreaPicker
          id="rack-area"
          value={rack.locationId ?? null}
          none={NO_AREA}
          suggest={rack.site?.trim()}
          onPick={(to) => ('name' in to ? addArea(to.name, { rackIds: [rack.id], ...(within ? { parentId: within } : {}) }) : setRackLocation(rack.id, to.id ?? undefined))}
        />
      </div>
      <div className={styles.limitPair}>
        <div className={styles.field}>
          <label htmlFor="rack-height">Height (U)</label>
          <input
            id="rack-height"
            type="number"
            min={1}
            value={height ?? String(rack.ruHeight)}
            onChange={(e) => setHeight(e.target.value)}
            onBlur={commitHeight}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitHeight();
            }}
          />
        </div>
        {amount('depthMm', 'Depth (mm)')}
      </div>
      {note && <span className={styles.fieldError} role="status">{note}</span>}
      <div className={styles.limitPair}>
        {amount('maxWatts', 'Power cap (W)')}
        {amount('maxWeightKg', 'Weight cap (kg)')}
      </div>
      <div className={styles.rowBtns}>
        <button className={styles.btn} title="Its gear stays in the project, under Unplaced gear" onClick={onDelete}>Delete rack</button>
      </div>
    </div>
  );
}
