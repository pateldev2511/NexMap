import { useProjectStore } from '@/store/projectStore';
import { isParked } from '@/model/parked';
import { belongs } from '@/model/topologyRole';
import { NexIcon } from '@/ui/icons/NexIcon';
import styles from './LayersPanel.module.css';

/**
 * Layer management (Phase 5). Active layer receives new objects; eye toggles
 * visibility (hidden layers don't render); lock prevents move/delete on the layer.
 * Top of the list renders in front (higher order). Layer config is saved to
 * `.nexmap` and participates in undo/redo.
 */
export function LayersPanel() {
  useProjectStore((s) => s.rev);
  const active = useProjectStore((s) => s.activeLayerId);
  const s = useProjectStore.getState;
  // Render front-most (highest order) at the top.
  const layers = [...s().layersAll()].reverse();
  const hideRackOnly = useProjectStore((st) => st.hideRackOnly);
  // Drawn here although it belongs in a rack: power, panels, shelves.
  const rackOnly = s().devicesAll().filter((d) => !isParked(d) && belongs(d) === 'rack').length;

  return (
    <div className={styles.panel}>
      <div className={styles.header}>
        <span>Layers</span>
        <button
          className={styles.add}
          onClick={() => s().addLayer()}
          title="Add layer"
          aria-label="Add layer"
        >
          <NexIcon name="plus" />
        </button>
      </div>
      <div className={styles.list}>
        {layers.map((l, i) => {
          const visible = s().isLayerVisible(l.id);
          return (
            <div
              key={l.id}
              className={`${styles.row} ${l.id === active ? styles.active : ''}`}
              onClick={() => s().setActiveLayer(l.id)}
            >
              <button
                className={`${styles.iconBtn} ${visible ? '' : styles.off}`}
                onClick={(e) => {
                  e.stopPropagation();
                  s().setLayerVisible(l.id, !visible);
                }}
                title={visible ? 'Hide layer' : 'Show layer'}
                aria-label={visible ? 'Hide layer' : 'Show layer'}
              >
                <NexIcon name={visible ? 'eye' : 'eye-off'} />
              </button>
              <button
                className={`${styles.iconBtn} ${l.locked ? '' : styles.off}`}
                onClick={(e) => {
                  e.stopPropagation();
                  s().setLayerLocked(l.id, !l.locked);
                }}
                title={l.locked ? 'Unlock layer' : 'Lock layer'}
                aria-label={l.locked ? 'Unlock layer' : 'Lock layer'}
              >
                <NexIcon name={l.locked ? 'lock' : 'unlock'} />
              </button>
              <input
                className={styles.name}
                value={l.name}
                onChange={(e) => s().renameLayer(l.id, e.target.value)}
                onBlur={() => s().endEdit()}
                onClick={(e) => e.stopPropagation()}
              />
              <button
                className={styles.iconBtn}
                disabled={i === 0}
                onClick={(e) => {
                  e.stopPropagation();
                  s().moveLayer(l.id, 1);
                }}
                title="Move up (front)"
                aria-label="Move layer up"
              >
                <NexIcon name="arrow-up" />
              </button>
              <button
                className={styles.iconBtn}
                disabled={i === layers.length - 1}
                onClick={(e) => {
                  e.stopPropagation();
                  s().moveLayer(l.id, -1);
                }}
                title="Move down (back)"
                aria-label="Move layer down"
              >
                <NexIcon name="arrow-down" />
              </button>
              {layers.length > 1 && (
                <button
                  className={`${styles.iconBtn} ${styles.del}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (
                      confirm(`Delete layer "${l.name}"? Objects move to another layer.`)
                    )
                      s().deleteLayer(l.id);
                  }}
                  title="Delete layer"
                  aria-label="Delete layer"
                >
                  <NexIcon name="close" />
                </button>
              )}
            </div>
          );
        })}
        {rackOnly > 0 && (
          <div className={`${styles.row} ${styles.rackOnly}`}>
            <button
              className={`${styles.iconBtn} ${hideRackOnly ? styles.off : ''}`}
              aria-pressed={!hideRackOnly}
              onClick={() => s().setHideRackOnly(!hideRackOnly)}
              title={hideRackOnly ? 'Show it on the diagram' : 'Hide it on the diagram. Nothing is deleted, and exports still have it'}
              aria-label="Show gear that is only in the rack"
            >
              <NexIcon name={hideRackOnly ? 'eye-off' : 'eye'} />
            </button>
            <span>Only in the rack ({rackOnly})</span>
          </div>
        )}
      </div>
    </div>
  );
}
