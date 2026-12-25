import { useState } from 'react';
import { useProjectStore } from '@/store/projectStore';
import { clampRackUnits } from '@/model/schema';
import type { Rack } from '@/model/types';
import { announce } from '@/ui/announce';
import { positiveOrNone } from './numberField';
import { slotOf, topU } from './rackModel';
import { AreaPicker, StandChoice } from './AreaForms';
import { areaIdOf, NO_AREA } from './areas';
import { FACINGS, buildOf, facing, isBracket, isOnWall, noRoomText, type Build } from './wall';
import { BRACKET_MAX_U } from './rackTypes';
import styles from './RackDesigner.module.css';

/** The focused rack itself: its name, size, place and limits, and deleting it. Shown when no gear is selected. */
export function RackSettings({ rack, onDelete }: { rack: Rack; onDelete: () => void }) {
  const { updateRack, rebuildRack, endEdit, setRackLocation, addArea, devicesAll, locationsAll } = useProjectStore.getState();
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
    const asked = clampRackUnits(height);
    const wanted = isBracket(rack) ? Math.min(asked, Math.max(BRACKET_MAX_U, rack.ruHeight)) : asked;
    const next = Math.max(wanted, top);
    const why = next > wanted
      ? `Gear reaches U${top}, so the rack can’t be lower than that.`
      : wanted < asked ? `A vertical bracket has ${BRACKET_MAX_U}U at most. For more, choose a wall cabinet or an open frame.` : null;
    setNote(why);
    if (why) announce(why);
    if (next !== rack.ruHeight) updateRack(rack.id, { ruHeight: rack.ruHeight }, { ruHeight: next });
    endEdit();
  }

  // A new room starts where the rack's room is: in the same building.
  const home = locationsAll().find((l) => l.id === areaIdOf(locationsAll(), rack.locationId));
  const within = home?.parentId;

  /** Off the floor and onto a wall, or back; a cabinet, an open frame, or a bracket. */
  function rebuild(to: { wall: boolean; build: Build }) {
    const { moves, left } = rebuildRack(rack.id, to);
    const why = left.length > 0
      ? noRoomText(left)
      : moves.length > 0 ? `Moved ${moves.map((m) => `${m.device.name || 'gear'} to U${m.ru}`).join(', ')}, to fit.` : null;
    setNote(why);
    if (why) announce(why);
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
      <StandChoice wall={isOnWall(rack)} onChange={(wall) => rebuild({ wall, build: isBracket(rack) ? 'closed' : buildOf(rack) })} label="Floor or wall" />
      <div className={styles.field}>
        <label htmlFor="rack-build">How it is built</label>
        <select id="rack-build" value={buildOf(rack)} onChange={(e) => rebuild({ wall: isOnWall(rack), build: e.target.value as Build })}>
          <option value="closed">{isOnWall(rack) ? 'Wall cabinet' : 'Cabinet'}</option>
          <option value="open">{isOnWall(rack) ? 'Open wall frame' : 'Open two-post rack'}</option>
          {isOnWall(rack) && <option value="bracket">Vertical bracket</option>}
        </select>
        {isBracket(rack) && <small className={styles.note}>Holds gear flat against the wall. U1 is at the wall.</small>}
      </div>
      {isBracket(rack) && (
        <div className={styles.field}>
          <label htmlFor="rack-faces">Ports face</label>
          <select
            id="rack-faces"
            value={facing(rack)}
            onChange={(e) => {
              const to = e.target.value;
              updateRack(rack.id, { portsFace: rack.portsFace }, { portsFace: to === 'up' ? undefined : (to as Rack['portsFace']) });
              endEdit();
            }}
          >
            {FACINGS.map((f) => (
              <option key={f.key} value={f.key}>
                {f.label}
              </option>
            ))}
          </select>
          <small className={styles.note}>As you stand in front of the wall.</small>
        </div>
      )}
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
          <label htmlFor="rack-height">{isBracket(rack) ? 'Units (U)' : 'Height (U)'}</label>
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
        {amount('depthMm', isBracket(rack) ? 'Length (mm)' : 'Depth (mm)')}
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
