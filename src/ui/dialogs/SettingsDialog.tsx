import { emptyPicker } from '@/lib/emptyPicker';
import { isStorageKept, keepStorage } from '@/persistence/keepStorage';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { clearPrefs, prefsPersistent } from '@/lib/prefs';
import {
  MAX_SETTINGS_FILE,
  exportSettings,
  importSettings,
  resetSection,
  useSectionIsDefault,
  useSetting,
  type SectionId,
} from '@/lib/settings';
import { playFx, setFx } from '@/fx/fx';
import { downloadBlob } from '@/io/export/raster';
import { canWriteBack, canOpenPicker } from '@/persistence/fsaccess';
import { clearDefaultLogo } from '@/persistence/defaultLogo';
import { clearSnapshots } from '@/persistence/snapshots';
import { NexIcon, type NexIconName } from '@/ui/icons/NexIcon';
import { useModalDialog } from './useModalDialog';
import { COLOUR_SETTINGS } from '@/rack/cableColors';
import { AccentPicker, CableColour, Pick, Row, Segmented, Slider, Switch } from './SettingsControls';
import { CanvasPreview } from './CanvasPreview';
import { matchesSetting } from './settingsSearch';
import shared from './ImportDialog.module.css';
import styles from './SettingsDialog.module.css';

interface Item {
  label: string;
  hint?: string;
  /** Other words someone might search for. */
  find?: string;
  control: ReactNode;
}
interface Section {
  id: SectionId | 'data';
  title: string;
  icon: NexIconName;
  /** Shown above the rows while the section isn't being filtered. */
  intro?: ReactNode;
  items: Item[];
}

const SIZES = [
  { value: 'small' as const, label: 'Small' },
  { value: 'normal' as const, label: 'Normal' },
  { value: 'large' as const, label: 'Large' },
  { value: 'larger' as const, label: 'Larger' },
];

/**
 * Settings. Every change applies at once (settings.ts puts it on the page) and is kept
 * in this browser only. One long page with a section list beside it, so everything can
 * be found by scrolling, by section or by typing.
 */
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { titleId, dialogProps } = useModalDialog(onClose);
  const [query, setQuery] = useState('');
  const [current, setCurrent] = useState<Section['id']>('appearance');
  const bodyRef = useRef<HTMLDivElement>(null);
  /** Set by a jump, so the scroll it causes doesn't pick another section near the end. */
  const jumped = useRef(false);
  const effects = useSetting('effects');
  const reduceMotion = useSetting('reduceMotion');

  const sections: Section[] = [
    {
      id: 'appearance',
      title: 'Appearance',
      icon: 'theme',
      items: [
        {
          label: 'Theme',
          hint: 'System follows your computer, and changes with it.',
          find: 'dark mode light os night colour color',
          control: (
            <Segmented
              setting="theme"
              label="Theme"
              options={[
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
                { value: 'system', label: 'System' },
              ]}
            />
          ),
        },
        {
          label: 'Accent color',
          hint: 'Adjusted where needed so text stays readable in both themes.',
          find: 'colour highlight brand custom',
          control: <AccentPicker />,
        },
        {
          label: 'Density',
          hint: 'Compact fits more in the panels.',
          find: 'spacing comfortable compact',
          control: (
            <Segmented
              setting="density"
              label="Density"
              options={[
                { value: 'comfortable', label: 'Comfortable' },
                { value: 'compact', label: 'Compact' },
              ]}
            />
          ),
        },
        {
          label: 'Interface text size',
          hint: 'Panels, menus and dialogs. Device labels have their own size below.',
          find: 'font zoom scale bigger',
          control: <Segmented setting="textSize" label="Interface text size" options={SIZES} />,
        },
      ],
    },
    {
      id: 'canvas',
      title: 'Canvas',
      icon: 'iso',
      intro: <CanvasPreview />,
      items: [
        {
          label: 'Background grid',
          find: 'dots lines none',
          control: (
            <Segmented
              setting="grid"
              label="Background grid"
              options={[
                { value: 'dots', label: 'Dots' },
                { value: 'lines', label: 'Lines' },
                { value: 'none', label: 'None' },
              ]}
            />
          ),
        },
        {
          label: 'Grid strength',
          find: 'contrast faint visible',
          control: <GridStrength />,
        },
        {
          label: 'Snap to grid',
          hint: 'When off, devices still line up with their neighbours. Hold Alt to move freely.',
          find: 'align',
          control: <Switch setting="snapToGrid" label="Snap to grid" />,
        },
        {
          label: 'Device label size',
          find: 'name font text',
          control: <Segmented setting="labelSize" label="Device label size" options={SIZES} />,
        },
        {
          label: 'Show descriptions',
          find: 'hide label notes',
          control: <Switch setting="showDescriptions" label="Show descriptions" />,
        },
        {
          label: 'Show management IPs',
          find: 'hide label address',
          control: <Switch setting="showIps" label="Show management IPs" />,
        },
        {
          label: 'Show interface labels',
          find: 'hide port names',
          control: <Switch setting="showInterfaces" label="Show interface labels" />,
        },
        {
          label: 'New link style',
          hint: 'For links you draw from now on. Change existing ones in the Inspector.',
          find: 'default routing straight orthogonal right angle curved cable connection',
          control: (
            <Segmented
              setting="linkStyle"
              label="New link style"
              options={[
                { value: 'straight', label: 'Straight' },
                { value: 'orthogonal', label: 'Right angles' },
                { value: 'curved', label: 'Curved' },
              ]}
            />
          ),
        },
        {
          label: 'New link arrow',
          find: 'default direction head cable connection',
          control: (
            <Segmented
              setting="linkArrow"
              label="New link arrow"
              options={[
                { value: 'none', label: 'None' },
                { value: 'end', label: 'At the end' },
                { value: 'both', label: 'Both ends' },
              ]}
            />
          ),
        },
        {
          label: 'Minimap',
          hint: 'Hidden on small screens either way.',
          find: 'overview navigator',
          control: <Switch setting="minimap" label="Minimap" />,
        },
      ],
    },
    {
      id: 'cables',
      title: 'Cables',
      icon: 'plug',
      intro: <p>The colour that new cables get, by what they are. Cables that are there keep theirs.</p>,
      items: (Object.entries(COLOUR_SETTINGS) as [keyof typeof COLOUR_SETTINGS, string][]).map(([key, label]) => ({
        label,
        find: 'cable colour color rack',
        control: <CableColour setting={key} label={label} />,
      })),
    },
    {
      id: 'input',
      title: 'Mouse & touchpad',
      icon: 'select',
      items: [
        {
          label: 'Connect behavior',
          hint: 'How links and cables are drawn.',
          find: 'click drag behaviour link cable',
          control: (
            <Pick
              setting="connectMode"
              label="Connect behavior"
              options={[
                { value: 'both', label: 'Click or drag' },
                { value: 'drag', label: 'Drag only' },
                { value: 'click', label: 'Click only' },
              ]}
            />
          ),
        },
        {
          label: 'Scroll wheel',
          hint: 'Pinch and Ctrl+scroll always zoom.',
          find: 'pan zoom touchpad two finger behaviour',
          control: (
            <Pick
              setting="wheelAction"
              label="Scroll wheel behavior"
              options={[
                { value: 'pan', label: 'Pans the canvas' },
                { value: 'zoom', label: 'Zooms' },
              ]}
            />
          ),
        },
        {
          label: 'Zoom speed',
          hint: 'For scrolling and pinching on a touchpad.',
          find: 'faster slower sensitivity wheel',
          control: <Slider setting="zoomSpeed" label="Zoom speed" min={25} max={200} step={25} />,
        },
        {
          label: 'Reverse zoom direction',
          hint: 'Scroll down to zoom in. Pinching is not affected.',
          find: 'invert natural wheel',
          control: <Switch setting="invertZoom" label="Reverse zoom direction" />,
        },
      ],
    },
    {
      id: 'motion',
      title: 'Sound & motion',
      icon: 'effects-on',
      items: [
        {
          label: 'Sounds and effects',
          hint: 'Clicks, snaps and animations while cabling.',
          find: 'audio mute',
          control: <Switch setting="effects" label="Sounds and effects" onChange={setFx} />,
        },
        {
          label: 'Volume',
          find: 'audio loud quiet mute',
          control: (
            <Slider
              setting="volume"
              label="Volume"
              min={0}
              max={100}
              step={5}
              disabled={!effects}
              onSettled={() => playFx('plug')}
            />
          ),
        },
        {
          label: 'Reduced motion',
          hint: 'Minimize animations everywhere.',
          find: 'animation accessibility',
          control: <Switch setting="reduceMotion" label="Reduced motion" />,
        },
        {
          label: 'Living motion',
          hint: reduceMotion
            ? 'Reduced motion is on, which stops all animation.'
            : 'How much the diagram moves on its own.',
          find: 'animation flow leds pulse',
          control: (
            <Pick
              setting="motionLevel"
              label="Living motion level"
              disabled={reduceMotion}
              options={[
                { value: 'full', label: 'Full: flowing links, LEDs' },
                { value: 'subtle', label: 'Subtle: no flow' },
                { value: 'off', label: 'Off: static diagram' },
              ]}
            />
          ),
        },
      ],
    },
    {
      id: 'data',
      title: 'Data & privacy',
      icon: 'lock',
      items: [
        {
          label: 'Settings file',
          hint: 'Take these settings to another browser. Your designs are not included.',
          find: 'export import backup json save load',
          control: <SettingsFile />,
        },
        {
          label: 'This browser',
          hint: 'All NexMap data stays on this device.',
          find: 'browser capabilities file system indexeddb autosave local storage used privacy',
          control: <Capabilities />,
        },
        {
          label: 'Clear local data',
          hint: 'Deletes autosaves and settings from this browser. Files you saved are not affected.',
          find: 'delete erase reset privacy',
          control: (
            <button className={`${shared.btn} ${styles.danger}`} onClick={() => void clearData()}>
              Clear all local data…
            </button>
          ),
        },
      ],
    },
  ];

  const shown = sections
    .map((s) => ({
      ...s,
      items: s.items.filter((i) => matchesSetting(query, s.title, i.label, i.hint, i.find)),
    }))
    .filter((s) => s.items.length > 0);
  const searching = query.trim() !== '';

  /** The section list follows the scroll: the last heading at or above the top edge. */
  const onScroll = () => {
    const body = bodyRef.current;
    if (jumped.current) {
      jumped.current = false;
      return;
    }
    if (!body) return;
    const all = [...body.querySelectorAll<HTMLElement>('[data-section]')];
    const atEnd = body.scrollTop + body.clientHeight >= body.scrollHeight - 2;
    const top = body.getBoundingClientRect().top + 60;
    const passed = all.filter((el) => el.getBoundingClientRect().top <= top);
    const el = atEnd ? all[all.length - 1] : (passed[passed.length - 1] ?? all[0]);
    if (el) setCurrent(el.dataset.section as Section['id']);
  };
  const jump = (id: Section['id']) => {
    setQuery('');
    // After the full list is back on the page.
    requestAnimationFrame(() => {
      const body = bodyRef.current;
      const el = body?.querySelector<HTMLElement>(`[data-section="${id}"]`);
      if (!body || !el) return;
      const from = body.scrollTop;
      body.scrollTop += (el.getBoundingClientRect().top - body.getBoundingClientRect().top) / scaleOf(body);
      jumped.current = body.scrollTop !== from;
      setCurrent(id);
    });
  };

  return (
    <div className={`${shared.overlay} ${styles.overlay}`} onClick={onClose}>
      <div
        className={`${shared.dialog} ${styles.dialog}`}
        {...dialogProps}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={shared.head}>
          <h2 id={titleId}>Settings</h2>
          <label className={styles.search}>
            <NexIcon name="search" size={14} />
            <input
              type="search"
              placeholder="Search settings"
              aria-label="Search settings"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (bodyRef.current) bodyRef.current.scrollTop = 0;
              }}
              onKeyDown={(e) => {
                // First Escape clears the search, the next one closes the dialog.
                if (e.key !== 'Escape' || !query) return;
                e.preventDefault();
                e.stopPropagation();
                setQuery('');
              }}
            />
          </label>
          <button className={shared.close} onClick={onClose} aria-label="Close">
            <NexIcon name="close" />
          </button>
        </div>
        <div className={styles.columns}>
          <nav className={styles.nav} aria-label="Settings sections">
            {sections.map((s) => (
              <button
                key={s.id}
                aria-current={!searching && current === s.id ? 'true' : undefined}
                onClick={() => jump(s.id)}
              >
                <NexIcon name={s.icon} size={16} />
                <span>{s.title}</span>
              </button>
            ))}
          </nav>
          <div className={styles.body} ref={bodyRef} onScroll={onScroll}>
            {shown.map((s) => (
              <section key={s.id} data-section={s.id} aria-label={s.title}>
                <div className={styles.sectionHead}>
                  <h3>{s.title}</h3>
                  {s.id !== 'data' && !searching && <ResetButton id={s.id} title={s.title} />}
                </div>
                {!searching && s.intro}
                {s.items.map((i) => (
                  <Row key={i.label} label={i.label} hint={i.hint}>
                    {i.control}
                  </Row>
                ))}
              </section>
            ))}
            {shown.length === 0 && (
              <p className={styles.none} role="status">
                No settings match “{query.trim()}”.
              </p>
            )}
          </div>
        </div>
        <div className={shared.foot}>
          <span className={styles.footNote}>
            {prefsPersistent()
              ? 'Changes apply right away and are kept in this browser.'
              : 'This browser blocks storage, so changes last for this session only.'}
          </span>
          <button className={`${shared.btn} ${shared.primary}`} onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

/** Screen px per CSS px: rects are in the former, scrollTop in the latter (text size). */
function scaleOf(el: HTMLElement): number {
  return el.getBoundingClientRect().height / el.offsetHeight || 1;
}

function GridStrength() {
  const none = useSetting('grid') === 'none';
  return (
    <Slider setting="gridStrength" label="Grid strength" min={25} max={200} step={25} disabled={none} />
  );
}

function ResetButton({ id, title }: { id: SectionId; title: string }) {
  const untouched = useSectionIsDefault(id);
  return (
    <button
      className={styles.reset}
      disabled={untouched}
      aria-label={`Reset ${title} to defaults`}
      onClick={() => resetSection(id)}
    >
      Reset to defaults
    </button>
  );
}

function SettingsFile() {
  const input = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function load(file: File) {
    let text: string;
    try {
      // One byte past the limit is enough for importSettings to refuse a huge file.
      text = await file.slice(0, MAX_SETTINGS_FILE + 1).text();
    } catch {
      setResult({ ok: false, text: 'The file could not be read.' });
      return;
    }
    const r = importSettings(text);
    if (!r.ok) setResult({ ok: false, text: r.error });
    else {
      const n = (count: number) => `${count} setting${count === 1 ? '' : 's'}`;
      setResult({
        ok: true,
        text: `${n(r.applied)} applied.${r.skipped ? ` ${n(r.skipped)} not recognised and skipped.` : ''}`,
      });
    }
  }

  return (
    <div className={styles.stack}>
      <div className={styles.buttons}>
        <button
          className={shared.btn}
          onClick={() => {
            downloadBlob(new Blob([exportSettings()], { type: 'application/json' }), 'nexmap-settings.json');
            setResult({ ok: true, text: 'Saved as nexmap-settings.json.' });
          }}
        >
          Export
        </button>
        <button className={shared.btn} onClick={() => input.current?.click()}>
          Import…
        </button>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label="Settings file to import"
          onClick={emptyPicker}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void load(file);
          }}
        />
      </div>
      <div role="status" className={result && !result.ok ? styles.bad : styles.good}>
        {result?.text}
      </div>
    </div>
  );
}

const idbAvailable = typeof indexedDB !== 'undefined';

function Capabilities() {
  const [usage, setUsage] = useState('…');
  const [safe, setSafe] = useState<boolean | null>(null);
  useEffect(() => void isStorageKept().then(setSafe), []);
  useEffect(() => {
    const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`;
    const estimate = navigator.storage?.estimate?.();
    if (!estimate) setUsage('unknown');
    estimate
      ?.then(({ usage: used = 0, quota = 0 }) => setUsage(quota ? `${mb(used)} of ${mb(quota)}` : mb(used)))
      .catch(() => setUsage('unknown'));
  }, []);
  const files = canWriteBack || canOpenPicker;
  const kept = prefsPersistent();
  const lines: [boolean, string][] = [
    [files, files ? 'Save writes back to your file' : 'Save downloads a new file each time'],
    [idbAvailable, idbAvailable ? 'Autosave and recovery are on' : 'Autosave is off, so save often'],
    [kept, kept ? 'Settings are remembered' : 'Settings last for this session only'],
    ...(safe === null
      ? []
      : [[safe, safe ? 'The browser will keep your autosaves' : 'The browser may delete autosaves if the disk fills up'] as [boolean, string]]),
  ];
  return (
    <ul className={styles.caps}>
      {lines.map(([ok, text]) => (
        <li key={text}>
          <NexIcon
            name={ok ? 'check' : 'warning'}
            size={14}
            style={{ color: ok ? 'var(--accent)' : 'var(--sev-warn)' }}
          />
          {text}
        </li>
      ))}
      {safe === false && (
        <li>
          <button className={shared.btn} onClick={() => void keepStorage().then(setSafe)}>
            Ask it to keep them
          </button>
        </li>
      )}
      <li className={styles.usage}>Storage used: {usage}</li>
    </ul>
  );
}

async function clearData() {
  if (
    !confirm(
      'Delete ALL local NexMap data (autosaves, version history and preferences)? This cannot be undone. Export your project first if you want to keep it.',
    )
  )
    return;
  try {
    clearPrefs();
    if (idbAvailable) {
      await clearSnapshots();
      await clearDefaultLogo();
      await new Promise<void>((res) => {
        const r = indexedDB.deleteDatabase('nexmap');
        r.onsuccess = r.onerror = r.onblocked = () => res();
      });
    }
  } finally {
    location.reload();
  }
}
