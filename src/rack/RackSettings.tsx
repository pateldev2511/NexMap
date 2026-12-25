import { useState } from 'react';
import { useProjectStore } from '@/store/projectStore';
import { clampRackUnits } from '@/model/schema';
import type { Rack } from '@/model/types';
import { PlaceSelect } from '@/ui/PlaceSelect';
import { announce } from '@/ui/announce';
import { positiveOrNone } from './numberField';
import { slotOf, topU } from './rackModel';
import styles from './RackDesigner.module.css';

/** The focused rack itself: its name, size, place and limits, and deleting it. Shown when no gear is selected. */
export function RackSettings({ rack, onDelete }: { rack: Rack; onDelete: () => void }) {
  const { updateRack, endEdit, setRackLocation, addLocation, devicesAll, locationsAll } = useProjectStore.getState();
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
      <div className={styles.field}>
        <label htmlFor={locationsAll().length > 0 ? 'rack-place' : undefined}>Place</label>
        {locationsAll().length > 0 ? (
          <PlaceSelect id="rack-place" value={rack.locationId} onChange={(at) => setRackLocation(rack.id, at)} />
        ) : (
          <button
            type="button"
            className={styles.btn}
            title="Say where this rack stands. You can add buildings and rooms under Locations."
            onClick={() => setRackLocation(rack.id, addLocation(rack.site?.trim() || 'New site', 'site'))}
          >
            Add a site for it
          </button>
        )}
      </div>
      <div className={styles.rowBtns}>
        <button className={styles.btn} title="Its gear stays in the project, under Unplaced gear" onClick={onDelete}>Delete rack</button>
      </div>
    </div>
  );
}
