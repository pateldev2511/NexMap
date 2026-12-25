import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { keyboardRouter } from '@/input/router';
import { followSafariPinch } from '@/input/safariPinch';
import { useGestureLayer } from '@/input/useGestureLayer';
import { normalizeWheel, resolveWheel } from '@/input/wheel';
import { CARD_H, CARD_W, neighbour, overviewLayout, type Overview } from '@/lib/overviewLayout';
import { getWheelAction } from '@/lib/prefs';
import { getZoomOptions } from '@/lib/settings';
import { NO_SITE, SITE_LEVELS, levelInfo, type SiteCard, type SiteLevel } from '@/model/sites';
import { useProjectStore } from '@/store/projectStore';
import { announce } from '@/ui/announce';
import { requestDialog } from '@/ui/appEvents';
import { NexIcon } from '@/ui/icons/NexIcon';
import { useMediaQuery } from '@/ui/useMediaQuery';
import { SEVERITY_WORD, cardText, count, sizeText, useSites } from './useSites';
import styles from './Sites.module.css';

const SEV_CLASS = { info: styles.info, warn: styles.warn, error: styles.error, critical: styles.error } as const;

/**
 * Every site as one card, with the links between them: how many devices, the worst finding, and
 * where its links go. Opening one shows its own drawing. It only looks: nothing in the design
 * changes, and closing it leaves the canvas as it was.
 */
export function SitesOverview({ readOnly = false }: { readOnly?: boolean }) {
  const level = useProjectStore((s) => s.siteLevel);
  return level && <Overview level={level} readOnly={readOnly} />;
}

function Overview({ level, readOnly }: { level: SiteLevel; readOnly: boolean }) {
  const { cards } = useSites(level);
  const { showSites, openSite } = useProjectStore.getState();
  const narrow = useMediaQuery('(max-width: 720px)');
  const [asList, setAsList] = useState(narrow);
  const [find, setFind] = useState('');
  const [lit, setLit] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const info = levelInfo(level);
  const named = cards.filter((c) => c.key !== NO_SITE).length;

  const matches = useMemo(() => {
    const q = find.trim().toLowerCase();
    return new Map(
      cards.flatMap((c): [string, string | null][] => {
        if (!q || c.name.toLowerCase().includes(q)) return [[c.key, null]];
        const d = [...c.devices, ...c.racked].find((x) => [x.name, x.managementIp, x.role].some((v) => v?.toLowerCase().includes(q)));
        return d ? [[c.key, d.name || 'An unnamed device']] : [];
      }),
    );
  }, [cards, find]);
  const shown = cards.filter((c) => matches.has(c.key));

  const open = useCallback(
    (key: string) => {
      const site = cards.find((c) => c.key === key);
      if (openSite(level, key)) announce(`${site?.name} opened. ${site ? sizeText(site) : ''}`);
      else {
        const text = `${site?.name ?? 'That place'} has nothing on the diagram. Its devices are only in racks.`;
        useProjectStore.getState().setFlash(text);
      }
    },
    [cards, level, openSite],
  );
  const close = useCallback(() => showSites(null), [showSites]);

  // Like any window over the canvas: its keys are its own, and focus goes back where it was.
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    root.current?.focus({ preventScroll: true });
    const off = keyboardRouter.registerOverlay((e) => {
      if (e.key === 'Escape') {
        close();
        return true;
      }
      // The command menu, files and undo work here too. Nothing reaches the canvas below.
      const chord = e.metaKey || e.ctrlKey;
      return !(e.altKey || (chord ? ['s', 'o', 'e', 'k', 'z', ','].includes(e.key.toLowerCase()) : e.key === '?'));
    });
    return () => {
      off();
      if (document.activeElement === document.body && back?.isConnected) back.focus({ preventScroll: true });
    };
  }, [close]);

  return (
    <section ref={root} className={styles.overview} aria-label="Sites overview" tabIndex={-1} data-canvas-chrome>
      <header className={styles.head}>
        <h2>{info.many}</h2>
        <label className={styles.level}>
          <span>Show each</span>
          <select value={level} onChange={(e) => showSites(e.target.value as SiteLevel)} aria-label="What counts as a site">
            {SITE_LEVELS.map((l) => (
              <option key={l.key} value={l.key}>
                {l.one}
              </option>
            ))}
          </select>
        </label>
        <input
          ref={field}
          type="search"
          className={styles.find}
          value={find}
          placeholder="Find a site or a device"
          aria-label="Find a site or a device"
          onChange={(e) => setFind(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && shown[0]) open(shown[0].key);
            if (e.key === 'Escape') {
              e.stopPropagation();
              if (find) setFind('');
              else close();
            }
          }}
        />
        <div className={styles.which} role="group" aria-label="Show as">
          {([false, true] as const).map((list) => (
            <button key={String(list)} type="button" aria-pressed={asList === list} onClick={() => setAsList(list)}>
              {list ? 'List' : 'Map'}
            </button>
          ))}
        </div>
        {!readOnly && named > 0 && (
          <button type="button" className={styles.plain} aria-label="Tidy up by site…" title="Tidy up by site…" onClick={() => requestDialog({ dialog: 'tidy-sites' })}>
            <NexIcon name="tidy" />
            <span>Tidy up by site…</span>
          </button>
        )}
        <button type="button" className={styles.close} onClick={close} aria-label="Close the overview" title="Back to the diagram (Esc)">
          <NexIcon name="close" />
        </button>
      </header>
      <p className={styles.count} role="status">
        {find.trim() ? `${count(shown.length, 'match', 'matches')} for “${find.trim()}”` : `${count(named, info.one.toLowerCase(), info.many.toLowerCase())}, ${count(cards.reduce((n, c) => n + c.devices.length, 0), 'device')} on the diagram`}
      </p>
      {named === 0 ? (
        <NoSites level={level} />
      ) : asList ? (
        <SiteList cards={shown} matches={matches} onOpen={open} />
      ) : (
        <SiteMap cards={cards} matches={matches} searching={!!find.trim()} lit={lit} onLight={setLit} onOpen={open} />
      )}
    </section>
  );
}

function NoSites({ level }: { level: SiteLevel }) {
  const info = levelInfo(level);
  return (
    <div className={styles.none}>
      <h3>No device has a {info.one.toLowerCase()} yet</h3>
      <p>
        Add your {info.many.toLowerCase()} under <b>Locations</b> in the library. Then select the devices that stand in one, and choose it
        as their <b>Place</b> in the Inspector. Gear in a rack is where its rack is.
      </p>
      <button type="button" className={styles.primary} onClick={() => useProjectStore.getState().showSites(null)}>
        Back to the diagram
      </button>
    </div>
  );
}

/** What was found, in a word and a sign, never by colour alone. */
function Worst({ card }: { card: SiteCard }) {
  if (!card.worst)
    return (
      <span className={styles.fine}>
        <NexIcon name="check" size={12} /> Nothing found
      </span>
    );
  return (
    <span className={`${styles.found} ${SEV_CLASS[card.worst.severity]}`}>
      <NexIcon name={card.worst.severity === 'info' ? 'help' : 'warning'} size={12} />
      <b>{SEVERITY_WORD[card.worst.severity]}</b>
      <span className={styles.message}>{card.worst.message}</span>
    </span>
  );
}

const linksText = (c: SiteCard) =>
  c.links.length === 0 ? 'No links to others' : `${count(c.links.reduce((n, l) => n + l.count, 0), 'link')} to ${count(c.links.length, 'other')}`;

function SiteList({ cards, matches, onOpen }: { cards: SiteCard[]; matches: Map<string, string | null>; onOpen: (key: string) => void }) {
  return (
    <ul className={styles.list} aria-label="Sites">
      {cards.map((c) => (
        <li key={c.key}>
          <button type="button" className={styles.item} onClick={() => onOpen(c.key)} aria-label={cardText(c)}>
            <b className={styles.name}>{c.name}</b>
            <span className={styles.muted}>
              {sizeText(c)} · {linksText(c)}
            </span>
            {matches.get(c.key) ? <span className={styles.has}>Has {matches.get(c.key)}</span> : <Worst card={c} />}
          </button>
        </li>
      ))}
      {cards.length === 0 && <li className={styles.nothing}>No site or device has that name.</li>}
    </ul>
  );
}

interface Camera {
  x: number;
  y: number;
  k: number;
}
const MIN_K = 0.15;
const MAX_K = 2;

function SiteMap({
  cards,
  matches,
  searching,
  lit,
  onLight,
  onOpen,
}: {
  cards: SiteCard[];
  matches: Map<string, string | null>;
  searching: boolean;
  lit: string | null;
  onLight: (key: string | null) => void;
  onOpen: (key: string) => void;
}) {
  const plan = useMemo(() => overviewLayout(cards), [cards]);
  const view = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const cam = useRef<Camera>({ x: 0, y: 0, k: 1 });
  const touched = useRef(false);
  const moving = useGestureLayer(world);
  const frame = useRef(0);

  // The camera is the page's transform and nothing else: moving it draws no card again.
  const apply = useCallback(
    (next: Camera, now = false) => {
      cam.current = next;
      moving();
      const paint = () => {
        frame.current = 0;
        const { x, y, k } = cam.current;
        if (world.current) world.current.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
      };
      if (now) paint();
      else frame.current ||= requestAnimationFrame(paint);
    },
    [moving],
  );
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const zoom = useCallback(
    (factor: number, x: number, y: number) => {
      const c = cam.current;
      const k = Math.min(MAX_K, Math.max(MIN_K, c.k * factor));
      apply({ k, x: x - ((x - c.x) * k) / c.k, y: y - ((y - c.y) * k) / c.k });
      touched.current = true;
    },
    [apply],
  );
  const fit = useCallback(() => {
    const el = view.current;
    if (!el || el.clientWidth === 0) return;
    const k = Math.min(1.15, Math.max(MIN_K, Math.min((el.clientWidth - 48) / plan.width, (el.clientHeight - 48) / plan.height)));
    apply({ k, x: (el.clientWidth - plan.width * k) / 2, y: (el.clientHeight - plan.height * k) / 2 }, true);
  }, [apply, plan]);

  useLayoutEffect(() => {
    if (!touched.current) fit();
  }, [fit]);
  useEffect(() => {
    const el = view.current!;
    const ro = new ResizeObserver(() => !touched.current && fit());
    ro.observe(el);
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const to = resolveWheel(normalizeWheel(e), getWheelAction(), getZoomOptions());
      if (to.kind === 'zoom') zoom(to.factor, e.clientX - r.left, e.clientY - r.top);
      else {
        touched.current = true;
        apply({ ...cam.current, x: cam.current.x - to.dx, y: cam.current.y - to.dy });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    const stop = followSafariPinch(el, (factor, x, y) => {
      const r = el.getBoundingClientRect();
      zoom(factor, x - r.left, y - r.top);
    });
    return () => {
      ro.disconnect();
      el.removeEventListener('wheel', onWheel);
      stop();
    };
  }, [apply, fit, zoom]);

  // One finger or the mouse moves the map, two fingers zoom it. A press that goes nowhere is a click on its card.
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const dragged = useRef(false);
  const start = useRef({ x: 0, y: 0 });
  const local = (e: React.PointerEvent) => {
    const r = view.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onDown = (e: React.PointerEvent) => {
    if (e.button > 1) return;
    const p = local(e);
    if (fingers.current.size === 0) {
      dragged.current = false;
      start.current = p;
    }
    fingers.current.set(e.pointerId, p);
  };
  const onMove = (e: React.PointerEvent) => {
    const was = fingers.current.get(e.pointerId);
    if (!was) return;
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      fingers.current.clear();
      return;
    }
    const p = local(e);
    if (!dragged.current && fingers.current.size === 1 && Math.hypot(p.x - start.current.x, p.y - start.current.y) < 5) return;
    if (!dragged.current) {
      dragged.current = true;
      touched.current = true;
      try {
        view.current!.setPointerCapture(e.pointerId);
      } catch {
        /* a pointer made by a script can't be captured */
      }
    }
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
    fingers.current.set(e.pointerId, p);
    if (!other) {
      apply({ ...cam.current, x: cam.current.x + p.x - was.x, y: cam.current.y + p.y - was.y });
      return;
    }
    const [from, to] = [Math.hypot(was.x - other.x, was.y - other.y), Math.hypot(p.x - other.x, p.y - other.y)];
    const mid = { x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 };
    apply({ ...cam.current, x: cam.current.x + (p.x - was.x) / 2, y: cam.current.y + (p.y - was.y) / 2 });
    if (from > 0) zoom(to / from, mid.x, mid.y);
  };
  const onUp = (e: React.PointerEvent) => void fingers.current.delete(e.pointerId);

  /** Bring a card reached by keyboard into sight. */
  const reveal = useCallback(
    (key: string) => {
      const p = plan.at.get(key);
      const el = view.current;
      if (!p || !el) return;
      // A browser that scrolled to the button by itself: the map moves, not the page.
      el.scrollTo(0, 0);
      const { x, y, k } = cam.current;
      const need = (at: number, size: number, room: number) => (at < 12 ? 12 - at : at + size > room - 12 ? room - 12 - at - size : 0);
      const [dx, dy] = [need(x + p.x * k, CARD_W * k, el.clientWidth), need(y + p.y * k, CARD_H * k, el.clientHeight)];
      if (dx || dy) apply({ k, x: x + dx, y: y + dy });
    },
    [apply, plan],
  );
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent, key: string) => {
      const to = neighbour(plan.at, key, e.key);
      if (to === null) return;
      e.preventDefault();
      view.current!.querySelector<HTMLElement>(`[data-site="${CSS.escape(to)}"]`)?.focus({ preventScroll: true });
    },
    [plan],
  );
  const press = useCallback((key: string) => !dragged.current && onOpen(key), [onOpen]);

  return (
    <div className={styles.mapWrap}>
      <div
        ref={view}
        className={styles.map}
        data-testid="sites-map"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <div ref={world} className={styles.world} style={{ width: plan.width, height: plan.height }}>
          <Lines plan={plan} lit={lit} />
          {cards.map((c) => (
            <Card
              key={c.key}
              card={c}
              at={plan.at.get(c.key)!}
              has={searching ? (matches.get(c.key) ?? null) : null}
              dim={(searching && !matches.has(c.key)) || (!searching && lit !== null && lit !== c.key && !c.links.some((l) => l.key === lit))}
              onOpen={press}
              onLight={onLight}
              onReveal={reveal}
              onKeyDown={onKeyDown}
            />
          ))}
        </div>
      </div>
      <div className={styles.zoom}>
        <button type="button" aria-label="Zoom out" onClick={() => zoom(1 / 1.25, view.current!.clientWidth / 2, view.current!.clientHeight / 2)}>
          <NexIcon name="zoom-out" />
        </button>
        <button type="button" aria-label="Zoom in" onClick={() => zoom(1.25, view.current!.clientWidth / 2, view.current!.clientHeight / 2)}>
          <NexIcon name="zoom-in" />
        </button>
        <button
          type="button"
          aria-label="Show all sites"
          title="Show all sites"
          onClick={() => {
            touched.current = false;
            fit();
          }}
        >
          <NexIcon name="fit-screen" />
        </button>
      </div>
    </div>
  );
}

const Lines = memo(function Lines({ plan, lit }: { plan: Overview; lit: string | null }) {
  return (
    <svg className={styles.lines} width={plan.width} height={plan.height} aria-hidden="true">
      {plan.edges.map((e) => {
        const on = lit === null || e.a === lit || e.b === lit;
        return (
          <g key={`${e.a}|${e.b}`} className={on ? (lit === null ? undefined : styles.on) : styles.off}>
            <path d={e.d} strokeWidth={1.5 + Math.min(4, e.count) * 0.75} />
            {e.count > 1 && (
              <>
                <rect x={e.mid.x - 13} y={e.mid.y - 9} width={26} height={18} rx={9} />
                <text x={e.mid.x} y={e.mid.y + 4}>{`${e.count}×`}</text>
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
});

const Card = memo(function Card({
  card: c,
  at,
  has,
  dim,
  onOpen,
  onLight,
  onReveal,
  onKeyDown,
}: {
  card: SiteCard;
  at: { x: number; y: number };
  has: string | null;
  dim: boolean;
  onOpen: (key: string) => void;
  onLight: (key: string | null) => void;
  onReveal: (key: string) => void;
  onKeyDown: (e: React.KeyboardEvent, key: string) => void;
}) {
  return (
    <button
      type="button"
      className={`${styles.card} ${dim ? styles.dim : ''} ${c.key === NO_SITE ? styles.loose : ''}`}
      style={{ left: at.x, top: at.y, width: CARD_W, height: CARD_H }}
      data-site={c.key}
      aria-label={cardText(c)}
      onClick={() => onOpen(c.key)}
      onPointerEnter={(e) => e.pointerType === 'mouse' && onLight(c.key)}
      onPointerLeave={() => onLight(null)}
      onFocus={(e) => {
        if (!e.currentTarget.matches(':focus-visible')) return;
        onLight(c.key);
        onReveal(c.key);
      }}
      onBlur={() => onLight(null)}
      onKeyDown={(e) => onKeyDown(e, c.key)}
    >
      <b className={styles.name}>{c.name}</b>
      <span className={styles.muted}>{sizeText(c)}</span>
      <span className={styles.muted}>{linksText(c)}</span>
      {has ? <span className={styles.has}>Has {has}</span> : <Worst card={c} />}
    </button>
  );
});
