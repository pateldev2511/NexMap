import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { isTextTarget } from '@/input/router';
import { announce } from '@/ui/announce';
import { NexIcon } from '@/ui/icons/NexIcon';
import { ACTS, findTarget } from './acts';
import { readFacts, type Facts } from './facts';
import { PHONE, placeCard, type Box, type Tail } from './place';
import { TARGETS, TOURS, type Step, type Words } from './steps';
import type { TourKey } from './tour';
import styles from './TourCard.module.css';

/** How often it looks at what has been done and where things are. Nothing runs without a tour. */
const LOOK_MS = 120;
/** What a step opens takes a moment to be there. Only then does it note how things are. */
const SETTLE_MS = 350;
const readingTime = (words: string) => 1500 + words.length * 35;

const isTouch = () => window.matchMedia('(pointer: coarse)').matches;
const say = (w: Words) => (typeof w === 'string' ? w : isTouch() ? w.touch : w.mouse);

interface Look {
  target: Box | null;
  /** Something is in front that it is not about, or the person's hands are full. */
  aside: boolean;
  facts: Facts;
}

const isSame = (a: Look, b: Look) =>
  a.aside === b.aside && JSON.stringify(a.target) === JSON.stringify(b.target) && a.facts.devices === b.facts.devices;

function boxOf(step: Step): Box | null {
  const el = findTarget(step.at);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
}

/** A window over the design that this step is not about. */
function isCovered(step: Step): boolean {
  return [...document.querySelectorAll('[role="dialog"][aria-modal="true"], [role="menu"]')].some((el) => !step.within || !el.closest(`[data-testid="${step.within}"]`));
}

/**
 * One card beside the real thing, a step at a time. It never takes the page: everything else goes
 * on working, and it steps aside for a window or a drag.
 */
export function TourCard({ tour: key, sample, onEnd }: { tour: TourKey; sample: boolean; onEnd: () => void }) {
  const tour = TOURS[key];
  const steps = useMemo(() => {
    const now = readFacts();
    return tour.steps.filter((s) => !s.skip?.(now));
  }, [tour]);
  const [at, setAt] = useState(0);
  const step = steps[at]!;
  const isLast = at === steps.length - 1;
  const [reply, setReply] = useState<string | null>(null);
  /** On a phone, once they are at it, the card makes room and says only what to do. */
  const [isBrief, setBrief] = useState(false);
  const [look, setLook] = useState<Look>(() => ({ target: null, aside: true, facts: readFacts() }));
  const card = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  const [size, setSize] = useState({ w: 340, h: 200 });
  const end = useRef(onEnd);
  end.current = onEnd;
  /** Done with the last step, which may lead somewhere. */
  const finish = useRef(onEnd);
  finish.current = () => {
    onEnd();
    if (step.last) ACTS[step.last.act]();
  };

  const here = useRef(at);
  here.current = at;

  const go = useCallback(
    (by: 1 | -1) => {
      setReply(null);
      const next = here.current + by;
      if (next >= steps.length) finish.current();
      else setAt(Math.max(0, next));
    },
    [steps],
  );

  // Each step: open what it points at, tell it, and watch for what it waits for.
  useEffect(() => {
    let was: Facts | null = null;
    let wasWithin = false;
    let isDone = false;
    /** When the step began: the designer it is about may still be loading. */
    let began: number | null = null;
    let hands = false;
    let shown = false;
    const words = step.try && (typeof step.try.words === 'function' ? step.try.words(readFacts()) : step.try.words);
    setBrief(false);
    announce(`${tour.name}, ${at + 1} of ${steps.length}. ${step.title}. ${say(step.text)} ${words ? say(words) : ''} ${at === 0 ? 'Alt and Enter goes on, Escape ends the tour.' : ''}`);
    let next: ReturnType<typeof setTimeout> | undefined;

    const see = () => {
      if (began === null && document.querySelector(tour.side === 'rack' ? '#rack-pane-rack' : '[data-canvas-surface]')) {
        began = performance.now();
        if (step.ready) ACTS[step.ready]();
      }
      const settled = began !== null && performance.now() - began >= SETTLE_MS;
      const facts = readFacts();
      if (settled && !shown) {
        shown = true;
        const el = findTarget(step.at);
        el?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
      }
      const seen = { target: boxOf(step), aside: !settled || hands || (!isDone && isCovered(step)), facts };
      setLook((l) => (isSame(l, seen) ? l : seen));
      if (!settled) return;
      was ??= facts;
      if (isDone) return;
      if (step.try?.done(was, facts)) {
        isDone = true;
        const words = say(step.try.reply);
        if (!words) return go(1);
        setReply(words);
        announce(words);
        // The end of a tour is theirs to choose.
        if (at < steps.length - 1) next = setTimeout(() => go(1), readingTime(words));
      } else if (step.within) {
        // They closed the window it is about: there is nothing more to say about that.
        const isThere = document.querySelector(`[data-testid="${step.within}"]`) !== null;
        if (wasWithin && !isThere) {
          isDone = true;
          go(1);
        }
        wasWithin = isThere;
      }
    };
    const timer = setInterval(see, LOOK_MS);
    see();

    // A drag needs the whole screen.
    let from: { x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      if (card.current?.contains(e.target as Node)) return;
      from = { x: e.clientX, y: e.clientY };
      if (step.try && window.innerWidth <= PHONE) setBrief(true);
    };
    const move = (e: PointerEvent) => {
      if (from && e.buttons && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 8 && !hands) {
        hands = true;
        see();
      }
    };
    // Something from the library is carried by the browser, which lets go of the pointer for it.
    let carries = false;
    const up = () => {
      from = null;
      if (!carries) hands = false;
    };
    const drag = () => {
      carries = hands = true;
      see();
    };
    const drop = () => {
      carries = hands = false;
      from = null;
    };
    const on = { capture: true, passive: true } as const;
    window.addEventListener('pointerdown', down, on);
    window.addEventListener('pointermove', move, on);
    window.addEventListener('pointerup', up, on);
    window.addEventListener('pointercancel', up, on);
    window.addEventListener('dragstart', drag, on);
    window.addEventListener('dragend', drop, on);
    window.addEventListener('drop', drop, on);
    window.addEventListener('resize', see);
    return () => {
      clearInterval(timer);
      clearTimeout(next);
      window.removeEventListener('pointerdown', down, on);
      window.removeEventListener('pointermove', move, on);
      window.removeEventListener('pointerup', up, on);
      window.removeEventListener('pointercancel', up, on);
      window.removeEventListener('dragstart', drag, on);
      window.removeEventListener('dragend', drop, on);
      window.removeEventListener('drop', drop, on);
      window.removeEventListener('resize', see);
    };
  }, [step, at, steps, tour, go]);

  // Escape ends it, and Alt and Enter goes on, from wherever the keyboard is.
  const { aside } = look;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { ctrlKey, metaKey, shiftKey, altKey } = e;
      if (ctrlKey || metaKey || shiftKey) return;
      if (e.key === 'Enter' && altKey) go(1);
      // While something is in front, or a field is typed in, the key is for that.
      else if (e.key === 'Escape' && !aside && !isTextTarget(e.target) && !document.querySelector('[aria-modal="true"], [role="menu"]')) end.current();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [go, aside]);

  // The last step has nothing to try, so Enter may end it: but only when nobody is typing.
  useEffect(() => {
    if (aside || step.try) return;
    const now = document.activeElement;
    if (!now || now === document.body || card.current?.contains(now)) main.current?.focus({ preventScroll: true });
  }, [aside, step]);

  // The keyboard goes on from the menu that has the tour, not from the start of the page.
  useLayoutEffect(() => {
    const el = card.current;
    return () => {
      if (el?.contains(document.activeElement)) document.querySelector<HTMLElement>(TARGETS.more)?.focus();
    };
  }, []);

  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const measure = () => setSize((s) => (s.w === el.offsetWidth && s.h === el.offsetHeight ? s : { w: el.offsetWidth, h: el.offsetHeight }));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const view = { w: window.innerWidth, h: window.innerHeight };
  const place = placeCard(look.target, size, view, step.stands);
  const words = step.try && (typeof step.try.words === 'function' ? step.try.words(look.facts) : step.try.words);
  const ring = look.target && !aside ? ringOf(look.target, view) : null;

  return createPortal(
    <>
      {ring && <div className={styles.ring} style={ring} data-testid="tour-ring" />}
      <div
        ref={card}
        className={styles.card}
        data-testid="tour"
        data-step={at + 1}
        data-aside={aside || undefined}
        data-brief={isBrief || undefined}
        data-within={step.within}
        data-tail={place.tail ?? undefined}
        role="region"
        aria-label={`Tour: ${tour.name}`}
        aria-hidden={aside || undefined}
        style={{ left: place.x, top: place.y, ...tailAt(place, look.target, size) }}
        // Its own keys and presses are not for the design behind it.
        onPointerDown={(e) => e.stopPropagation()}
      >
        <p className={styles.name}>{tour.name}</p>
        <h2>{step.title}</h2>
        <p className={styles.text}>{say(step.text)}</p>
        {step.try && words && (
          <div className={styles.try} data-done={reply !== null || undefined}>
            <NexIcon name={reply === null ? 'select' : 'check'} size={16} />
            <span>{reply ?? say(words)}</span>
            {reply === null && (
              <button type="button" onClick={() => ACTS[step.try!.act]()}>
                Show me
              </button>
            )}
          </div>
        )}
        <div className={styles.foot}>
          <span className={styles.dots} role="img" aria-label={`Step ${at + 1} of ${steps.length}`}>
            {steps.map((_, i) => (
              <i key={i} data-on={i === at || undefined} />
            ))}
          </span>
          {!isLast && (
            <button type="button" className={styles.quiet} onClick={onEnd}>
              Skip the tour
            </button>
          )}
          {at > 0 && (
            <button type="button" onClick={() => go(-1)}>
              Back
            </button>
          )}
          <button ref={main} type="button" className={styles.main} title="Alt+Enter" onClick={() => go(1)}>
            {isLast ? (step.last?.label ?? (sample ? 'Back to my work' : 'Done')) : 'Next'}
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}

/** A ring round it, with some air for a small thing, and inside the window. */
function ringOf(t: Box, view: { w: number; h: number }): CSSProperties {
  const air = Math.max(4, (26 - Math.min(t.w, t.h)) / 2);
  const x = Math.max(2, t.x - air);
  const y = Math.max(2, t.y - air);
  return { left: x, top: y, width: Math.min(t.w + 2 * air, view.w - x - 2), height: Math.min(t.h + 2 * air, view.h - y - 2) };
}

/** Where on its edge the card's tail is, so that it points at the thing. */
function tailAt(place: { x: number; y: number; tail: Tail }, t: Box | null, size: { w: number; h: number }): CSSProperties {
  if (!t || !place.tail) return {};
  const isSide = place.tail === 'left' || place.tail === 'right';
  const to = isSide ? t.y + t.h / 2 - place.y : t.x + t.w / 2 - place.x;
  return { '--tail': `${Math.max(18, Math.min(to, (isSide ? size.h : size.w) - 18))}px` } as CSSProperties;
}
