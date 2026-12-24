import { DeviceThumb } from '@/canvas/DeviceSprite';
import styles from './DesignerChooser.module.css';

export type DesignerMode = 'network' | 'rack';

/**
 * Entry chooser shown when no designer mode is active. The two designers edit the
 * same local .nexmap document — this just routes which editor + chrome you start in.
 */
export function DesignerChooser({
  onPick,
  onOpen,
}: {
  onPick: (mode: DesignerMode) => void;
  onOpen?: () => void;
}) {
  return (
    <div className={styles.root} role="dialog" aria-label="Choose a designer">
      <div className={styles.brand}>
        Nex<span>Map</span>
      </div>
      <div className={styles.tagline}>Local-first network &amp; rack design. No login, nothing leaves your machine.</div>

      <div className={styles.cards}>
        <button className={styles.card} onClick={() => onPick('network')} autoFocus>
          <span className={styles.art}>
            <i style={{ left: '7%', top: 66 }}><DeviceThumb type="router" width={116} height={92} /></i>
            <i style={{ left: '34%', top: 12 }}><DeviceThumb type="cloud" width={112} height={84} /></i>
            <i style={{ right: '5%', top: 70 }}><DeviceThumb type="firewall" width={116} height={92} /></i>
          </span>
          <h3>Network Designer</h3>
          <p>
            Draw topologies, connect devices, label links and validate as you go, in 2D or 3D.
          </p>
          <span className={styles.go}>Start designing a network →</span>
        </button>

        <button className={styles.card} onClick={() => onPick('rack')}>
          <span className={styles.art}>
            <i style={{ left: '8%', top: 14 }}><DeviceThumb type="rack" width={120} height={148} /></i>
            <i style={{ right: '6%', top: 22 }}><DeviceThumb type="switch" width={158} height={66} /></i>
            <i style={{ right: '6%', top: 90 }}><DeviceThumb type="server" width={158} height={74} /></i>
          </span>
          <h3>Rack Designer</h3>
          <p>
            Mount real gear, cable it port to port, walk around it in 3D, and hand off a cable
            schedule.
          </p>
          <span className={styles.go}>Start designing a rack →</span>
        </button>
      </div>

      {onOpen && (
        <div className={styles.foot}>
          Already have a project? <button onClick={onOpen}>Open a .nexmap file</button>
        </div>
      )}
    </div>
  );
}
