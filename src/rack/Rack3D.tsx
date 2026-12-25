import { useEffect, useRef, useState } from 'react';
import type { RackGestureApi } from './RackCanvas';
import { createRackScene, type RackScene, type Scene3DProps } from './rack3dScene';
import styles from './RackDesigner.module.css';

type Hint = Parameters<Scene3DProps['onHint']>[0];

/** React shell around the 3D room. Lazy-loaded: nobody pays for three.js until they ask. */
export default function Rack3D({
  gestureApi,
  ...props
}: Omit<Scene3DProps, 'onHint'> & {
  gestureApi?: React.MutableRefObject<RackGestureApi | null>;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const scene = useRef<RackScene | null>(null);
  const [hint, setHint] = useState<Hint>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    try {
      scene.current = createRackScene(mount.current!);
    } catch {
      setFailed(true); // no WebGL (locked-down VM, blocked GPU)
      return;
    }
    const s = scene.current;
    if (import.meta.env.DEV) (window as { __rack3d?: RackScene }).__rack3d = s;
    return () => {
      scene.current = null;
      s.dispose();
    };
  }, []);

  useEffect(() => {
    scene.current?.update({ ...props, onHint: setHint });
    // Hover hints re-render this shell on every pointer move; only real inputs may
    // reach update(), which walks the whole room.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.racks, props.index, props.areas, props.devices, props.cables, props.cableViews, props.selectedId, props.selectedCableId, props.host, props.aimAt, props.aimMove]);

  useEffect(() => {
    if (!gestureApi) return;
    gestureApi.current = {
      cancel: () => scene.current?.cancel(),
      active: () => false,
      clearArmed: () => scene.current?.cancel() ?? false,
    };
    return () => {
      gestureApi.current = null;
    };
  }, [gestureApi]);

  if (failed) {
    return (
      <div className={styles.room3d}>
        <p className={styles.hint}>
          3D needs WebGL, which this browser has turned off. Row view and Single rack do
          everything 3D does.
        </p>
      </div>
    );
  }
  return (
    <div className={styles.room3d} data-testid="rack-3d">
      <div ref={mount} className={styles.room3dMount} role="img" aria-label="Racks in 3D" />
      {hint && (
        <div
          className={`${styles.room3dHint} ${styles[`hint_${hint.tone}`] ?? ''}`}
          style={{ transform: `translate(${hint.x + 16}px, ${hint.y - 34}px)` }}
        >
          {hint.text}
        </div>
      )}
      <div className={styles.zoomControls} data-canvas-chrome>
        <button onClick={() => scene.current?.zoom(1 / 1.25)} aria-label="Zoom out" title="Zoom out">−</button>
        <button onClick={() => scene.current?.zoom(1.25)} aria-label="Zoom in" title="Zoom in">+</button>
        {(['angle', 'front', 'rear'] as const).map((v) => (
          <button key={v} className={styles.camBtn} onClick={() => scene.current?.view(v)} title={`Look from the ${v}`}>
            {v}
          </button>
        ))}
      </div>
      <p className={styles.room3dTip}>Drag to orbit · scroll to zoom · pull a cable from any jack</p>
    </div>
  );
}
