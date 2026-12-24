import { useEffect, useRef, useState } from 'react';
import { keyboardRouter } from '@/input/router';
import {
  COLOUR_BY,
  NO_GROUP,
  colourByInfo,
  type ColourGroup,
  type ColourView,
  type GroupStyle,
} from '@/model/colourBy';
import { useProjectStore } from '@/store/projectStore';
import { NexIcon } from '@/ui/icons/NexIcon';
import { useColourStore } from './colourStore';
import { stripes } from './tagArt';
import styles from './Colour.module.css';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Under the button that asks for the menu. */
function below(el: Element): { left: number; top: number } {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.bottom + 6 };
}

/** The toolbar's compact "Colour by" control. */
export function ColourButton({ className, activeClass }: { className: string; activeClass: string }) {
  const by = useColourStore((s) => s.by);
  const open = useColourStore((s) => s.menuAt !== null);
  const openMenu = useColourStore((s) => s.openMenu);
  const flow = useProjectStore((s) => s.flowMode);
  const label = by ? `Coloured by ${colourByInfo(by).label}` : 'Colour by VLAN, subnet, site…';
  return (
    <button
      className={`${className} ${by && !flow ? activeClass : ''}`}
      data-demote={by ? undefined : 'chrome-item'}
      data-colour-button
      disabled={flow}
      onClick={(e) => openMenu(open ? null : below(e.currentTarget))}
      title={flow ? 'Colours are off during a stress-test' : label}
      aria-label="Colour by"
      aria-haspopup="menu"
      aria-expanded={open}
    >
      <NexIcon name="colour-by" />
    </button>
  );
}

function Swatch({ group }: { group: GroupStyle | null }) {
  const line = group && stripes([{ ...group, key: '', text: '' }])[0];
  return (
    <svg className={styles.swatch} viewBox="0 0 18 14" aria-hidden="true">
      <rect
        x={1.25}
        y={1.25}
        width={15.5}
        height={11.5}
        rx={4}
        fill={group ? `var(--cb-${group.hue})` : 'var(--chrome-fg-muted)'}
        fillOpacity={group ? (group.line === 0 ? 0.75 : 0.25) : 0.1}
        stroke={group ? `var(--cb-${group.hue})` : 'var(--chrome-fg-subtle)'}
        strokeWidth={group ? 2.5 : 1}
        strokeDasharray={line?.dash && (group!.line === 1 ? '5 3' : '2 2.4')}
      />
    </svg>
  );
}

/** Colour, name and count of every group. Pointing highlights one; clicking isolates it. */
export function ColourLegend({ view }: { view: ColourView }) {
  const { isolated, toggleGroup, showAll, hover, setBy, openMenu } = useColourStore();
  const [open, setOpen] = useState(() => window.innerWidth > 640);
  useEffect(() => () => hover(null), [hover]);
  const info = colourByInfo(view.by);
  const row = (g: Pick<ColourGroup, 'key' | 'label' | 'detail' | 'devices' | 'links'>, style: GroupStyle | null) => {
    const about = `${plural(g.devices, 'device')}${g.links ? `, ${plural(g.links, 'link')}` : ''}`;
    const full = g.detail ? `${g.label} · ${g.detail}` : g.label;
    return (
      <li key={g.key}>
        <button
          className={styles.row}
          aria-pressed={isolated.has(g.key)}
          aria-label={`${full}: ${about}`}
          title={full.length > 25 ? full : undefined}
          onClick={() => toggleGroup(g.key)}
          onPointerEnter={(e) => e.pointerType !== 'touch' && hover(g.key)}
          onPointerLeave={() => hover(null)}
          onFocus={(e) => e.currentTarget.matches(':focus-visible') && hover(g.key)}
          onBlur={() => hover(null)}
        >
          <Swatch group={style} />
          <span className={styles.name}>
            {g.label}
            {g.detail && <span className={styles.detail}> {g.detail}</span>}
          </span>
          <span className={styles.count}>{g.devices}</span>
        </button>
      </li>
    );
  };
  return (
    <section
      className={`${styles.legend} ${open ? '' : styles.closed} ${isolated.size ? styles.isolating : ''}`}
      aria-label={`Colour by ${info.label}`}
      data-canvas-chrome
    >
      <div className={styles.head}>
        <button
          className={styles.headBtn}
          onClick={(e) => openMenu(below(e.currentTarget))}
          aria-haspopup="menu"
          title="Change what colours mean"
        >
          <span>Colour by</span> <b>{info.label}</b>
          <NexIcon name="chevron-down" size={12} />
        </button>
        <button
          className={styles.iconBtn}
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-label={open ? 'Hide legend' : 'Show legend'}
          title={open ? 'Hide legend' : 'Show legend'}
        >
          <NexIcon name={open ? 'chevron-up' : 'chevron-down'} size={14} />
        </button>
        <button className={styles.iconBtn} onClick={() => setBy(null)} aria-label="Turn colours off" title="Turn colours off">
          <NexIcon name="close" size={14} />
        </button>
      </div>
      {open && view.groups.length === 0 && <p className={styles.empty}>{info.empty}</p>}
      {open && view.groups.length > 0 && (
        <>
          <ul className={styles.rows}>
            {view.groups.map((g) => row(g, g))}
            {view.ungroupedDevices > 0 &&
              row({ key: NO_GROUP, label: info.none, devices: view.ungroupedDevices, links: 0 }, null)}
          </ul>
          {(view.multiDevices > 0 || isolated.size > 0) && (
            <div className={styles.foot}>
              <p>
                {view.multiDevices > 0 &&
                  `${plural(view.multiDevices, 'device')} ${view.multiDevices === 1 ? 'is' : 'are'} in more than one`}
              </p>
              {isolated.size > 0 && (
                <button className={styles.all} onClick={showAll} title="Show all (Esc)">
                  Show all
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

const MENU_W = 176;

/** What to colour by. Opens from the toolbar button or the legend's title. */
export function ColourMenu() {
  const { menuAt, by, setBy, openMenu } = useColourStore();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuAt) return;
    const back = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const close = () => openMenu(null);
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element;
      if (!ref.current?.contains(t) && !t.closest?.('[data-colour-button]')) close();
    };
    const off = keyboardRouter.registerOverlay((e) => {
      const items = [...(ref.current?.querySelectorAll<HTMLElement>('button') ?? [])];
      const at = items.indexOf(document.activeElement as HTMLElement);
      const go = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
      if (go !== undefined) {
        e.preventDefault();
        items[(go + items.length) % items.length]?.focus();
        return true;
      }
      if (e.key === 'Escape' || e.key === 'Tab') {
        close();
        return true;
      }
      return false;
    });
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('resize', close);
    return () => {
      off();
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('resize', close);
      back?.focus?.({ preventScroll: true });
    };
  }, [menuAt, openMenu]);
  if (!menuAt) return null;
  const options = [{ key: null, label: 'Off' }, ...COLOUR_BY] as const;
  return (
    <div
      ref={ref}
      className={styles.menu}
      role="menu"
      aria-label="Colour by"
      data-canvas-chrome
      style={{
        left: Math.max(8, Math.min(menuAt.left, window.innerWidth - MENU_W - 8)),
        top: Math.max(8, Math.min(menuAt.top, window.innerHeight - options.length * 30 - 48)),
      }}
    >
      <div className={styles.menuTitle}>Colour by</div>
      {options.map((o) => (
        <button
          key={o.label}
          className={styles.item}
          role="menuitemradio"
          aria-checked={by === o.key}
          onClick={() => setBy(o.key)}
        >
          <span className={styles.tick} aria-hidden="true">
            {by === o.key && <NexIcon name="check" size={14} />}
          </span>
          {o.label}
        </button>
      ))}
    </div>
  );
}
