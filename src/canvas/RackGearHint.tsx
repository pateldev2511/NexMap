import { useMemo, useState } from 'react';
import { useProjectStore } from '@/store/projectStore';
import { isParked } from '@/model/parked';
import { waitingGear } from '@/rack/ontoDiagram';
import { requestDialog } from '@/ui/appEvents';
import { NexIcon } from '@/ui/icons/NexIcon';
import styles from './RackGearHint.module.css';

/**
 * Says that the racks hold network gear this diagram doesn't show, and offers to add it. On an
 * empty diagram it is the way in; beside a drawn one it is a small note. Either can be put away.
 */
export function RackGearHint() {
  const rev = useProjectStore((s) => s.rev);
  const doc = useProjectStore((s) => s.docIdentity);
  const [hidden, setHidden] = useState<{ doc: number; count: number } | null>(null);
  const { waiting, empty } = useMemo(() => {
    void rev;
    const all = useProjectStore.getState().devicesAll();
    return { waiting: waitingGear(all).length, empty: all.every(isParked) };
  }, [rev]);
  // Put away until there is more of it, or another project.
  if (waiting === 0 || (hidden?.doc === doc && waiting <= hidden.count)) return null;
  const gear = `${waiting} device${waiting === 1 ? '' : 's'}`;
  const choose = () => requestDialog({ dialog: 'rack-gear' });
  const add = () => useProjectStore.getState().addRackGearToDiagram();

  return empty ? (
    <div className={styles.card} role="region" aria-label="Rack gear" data-canvas-chrome>
      <h2>Your racks are ready to become a network diagram</h2>
      <p>
        Add the {gear} from your racks here, arranged and connected the way they are cabled. Power strips, patch panels
        and cable managers stay in the rack.
      </p>
      <div className={styles.actions}>
        <button type="button" className={styles.primary} onClick={add}>
          Add {gear} to the diagram
        </button>
        <button type="button" className={styles.plain} onClick={choose}>
          Choose which
        </button>
        <button type="button" className={styles.plain} onClick={() => setHidden({ doc, count: waiting })}>
          Start with an empty diagram
        </button>
      </div>
    </div>
  ) : (
    <div className={styles.chip} role="region" aria-label="Rack gear" data-canvas-chrome>
      <NexIcon name="rack" size={14} />
      <span>{gear} from your racks not on this diagram</span>
      <button type="button" onClick={add}>
        Add
      </button>
      <button type="button" className={styles.choose} onClick={choose}>
        Choose
      </button>
      <button type="button" className={styles.close} aria-label="Hide this note" onClick={() => setHidden({ doc, count: waiting })}>
        <NexIcon name="close" size={12} />
      </button>
    </div>
  );
}
