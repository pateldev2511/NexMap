import { keys } from '@/lib/platform';
import type { CanvasMode, Projection } from '@/store/projectStore';
import { NexIcon, type NexIconName } from '@/ui/icons/NexIcon';
import { ColourButton } from './colour/ColourLegend';
import styles from './CanvasToolbar.module.css';

interface Props {
  mode: CanvasMode;
  onMode: (m: CanvasMode) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onHelp: () => void;
  projection: Projection;
  onToggleProjection: () => void;
  /** Blueprint skin on/off (back to flat). */
  onToggleBlueprint: () => void;
  onTidy: () => void;
  /** The overview of all sites. */
  onSites: () => void;
  /** Flow lens ("stress-test your design") — read-only blast-radius mode. */
  flowMode: boolean;
  onToggleFlow: () => void;
}

/**
 * Floating canvas toolbar. NexMap uses custom SVG controls here so the editor
 * chrome matches the device icon system instead of falling back to text glyphs.
 */
export function CanvasToolbar({
  mode,
  onMode,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onHelp,
  projection,
  onToggleProjection,
  onToggleBlueprint,
  onTidy,
  onSites,
  flowMode,
  onToggleFlow,
}: Props) {
  const iso = projection === 'iso';
  const blueprint = projection === 'blueprint';
  const tool = (m: CanvasMode, icon: NexIconName, key: string, title: string) => (
    <button
      className={`${styles.tool} ${mode === m ? styles.active : ''}`}
      onClick={() => onMode(m)}
      title={`${title} (${key})`}
      aria-pressed={mode === m}
      data-tour={`tool-${m}`}
      // Earned-quiet demotes per BUTTON so the active tool never dims (M3c).
      data-demote={mode === m ? undefined : 'chrome-item'}
    >
      <NexIcon name={icon} className={styles.toolIcon} />
      <span className={styles.key}>{key}</span>
    </button>
  );

  return (
    <div className={styles.toolbar} role="toolbar" aria-label="Canvas tools" data-canvas-chrome>
      {tool('select', 'select', 'V', 'Select')}
      {tool('lasso', 'lasso', 'Q', 'Lasso select')}
      {tool('pan', 'pan', 'H', 'Pan')}
      {tool('connect', 'connect', 'C', 'Connect')}
      {tool('text', 'text', 'T', 'Text note')}
      {tool('shape', 'shape', 'R', 'Zone / shape')}
      <span className={styles.divider} />
      <button
        className={`${styles.tool} ${iso ? styles.active : ''}`}
        data-demote={iso ? undefined : 'chrome-item'}
        onClick={onToggleProjection}
        title={iso ? 'Back to 2D' : 'See it in 3D'}
        aria-pressed={iso}
        aria-label="Toggle isometric view"
      >
        <NexIcon name="iso" className={styles.toolIcon} />
        <span className={styles.key}>3D</span>
      </button>
      {/* Icon-only: the toolbar already spans most of a 1280px canvas with both
          panels open, so the third view style mustn't widen it by a full tool. */}
      <button
        className={`${styles.tool} ${styles.compact} ${blueprint ? styles.active : ''}`}
        data-demote={blueprint ? undefined : 'chrome-item'}
        onClick={onToggleBlueprint}
        title={blueprint ? 'Leave blueprint view' : 'Blueprint view — a drafting sheet in one ink'}
        aria-pressed={blueprint}
        aria-label="Toggle blueprint view"
      >
        <NexIcon name="blueprint" className={styles.toolIcon} />
      </button>
      <button
        className={styles.icon}
        onClick={onTidy}
        title={`Tidy up: straighten rows, columns and gaps. Keeps your arrangement (${keys('⌘⇧L')})`}
        aria-label="Tidy up"
      >
        <NexIcon name="tidy" />
      </button>
      <button className={styles.icon} onClick={onSites} title="Sites overview: one card for each site" aria-label="Sites overview">
        <NexIcon name="sites" />
      </button>
      <ColourButton className={styles.icon!} activeClass={styles.active!} />
      <span className={styles.divider} />
      <button
        className={`${styles.tool} ${flowMode ? styles.active : ''}`}
        data-demote={flowMode ? undefined : 'chrome-item'}
        onClick={onToggleFlow}
        title={flowMode ? 'Exit stress-test (Esc)' : 'Stress-test your design — click a device to see what fails'}
        aria-pressed={flowMode}
        aria-label="Stress-test (Flow)"
        data-tour="test"
      >
        <NexIcon name="flow" className={styles.toolIcon} />
        <span className={styles.key}>{flowMode ? 'EXIT' : 'TEST'}</span>
      </button>
      <span className={styles.divider} />
      <button
        className={styles.icon}
        onClick={onUndo}
        disabled={!canUndo}
        title={`Undo (${keys('⌘Z')})`}
        aria-label="Undo"
      >
        <NexIcon name="undo" />
      </button>
      <button
        className={styles.icon}
        onClick={onRedo}
        disabled={!canRedo}
        title={`Redo (${keys('⌘⇧Z')})`}
        aria-label="Redo"
      >
        <NexIcon name="redo" />
      </button>
      <span className={styles.divider} />
      <button
        className={styles.icon}
        onClick={onHelp}
        title="Keyboard shortcuts (?)"
        aria-label="Help"
      >
        <NexIcon name="help" />
      </button>
    </div>
  );
}
