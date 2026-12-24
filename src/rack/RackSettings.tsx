import { useProjectStore } from '@/store/projectStore';
import type { Rack } from '@/model/types';
import { positiveOrNone } from './numberField';
import styles from './RackDesigner.module.css';

/** The focused rack itself: its name and limits, and deleting it. Shown when no gear is selected. */
export function RackSettings({ rack, onDelete }: { rack: Rack; onDelete: () => void }) {
  const { updateRack, endEdit } = useProjectStore.getState();
  const limit = (key: 'maxWatts' | 'maxWeightKg', label: string) => (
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
        {limit('maxWatts', 'Power cap (W)')}
        {limit('maxWeightKg', 'Weight cap (kg)')}
      </div>
      <div className={styles.rowBtns}>
        <button className={styles.btn} title="Its gear stays in the project, under Unplaced gear" onClick={onDelete}>Delete rack</button>
      </div>
    </div>
  );
}
