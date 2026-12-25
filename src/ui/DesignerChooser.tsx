import {
  forwardRef,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { NexIcon } from './icons/NexIcon';
import { NexMapLogo } from './deck/NexMapLogo';
import { APP_VERSION } from '../model/schema';
import { CATEGORY_LABEL, TEMPLATES, type TemplateCategory } from '../model/templates';
import type { Designer } from '../model/projectKind';
import { RACK_TEMPLATES, templatesByTier } from '../rack/rackTemplates';
import type { ProjectStart } from './firstrun/projectStart';
import { PEN_MARKS, type PenMark } from './home/art/penMarks';
import { DeckLauncher, ReelLightbox, type LaunchAction } from './home/HomeOverlays';
import { stageAt, storyProgress } from './home/storyStage';
import { useHomeMotion } from './home/useHomeMotion';
import { useSmoothScroll } from './home/useSmoothScroll';
import type { SiteSceneHandle, SiteSceneStatus } from './home/scene/SiteScene';
import { IS_MAC } from '@/lib/platform';
import styles from './DesignerChooser.module.css';

export type DesignerMode = Designer;

// The 3D model is its own chunk: the entry buttons paint and work before it arrives.
const SiteScene = lazy(() =>
  import('./home/scene/SiteScene').catch(() => ({ default: NoScene })),
);

/**
 * Stands in if the model's chunk cannot be fetched (a flaky connection, or a tab
 * left open across a deploy): the page and every way into the app still work.
 */
const NoScene: typeof import('./home/scene/SiteScene').default = forwardRef(
  function NoScene() {
    return null;
  },
);

const TEMPLATE_SECTIONS: TemplateCategory[] = ['home', 'enterprise'];

/** The three stops of the scroll story; the scene's stage 1–3 follows them. */
const STEPS = [
  {
    tag: 'Draw',
    title: 'Start with the room. End with the map.',
    body: 'Drop in routers, switches, firewalls and access points, then connect them. NexMap checks names, addresses and links while you draw, and points at anything that does not add up.',
  },
  {
    tag: 'Test',
    title: 'Pull a cable. See what goes dark.',
    body: 'Fail any link and NexMap marks every device that loses its way out. The single point of failure turns up on the drawing, not on install day.',
  },
  {
    tag: 'Document',
    title: 'Hand over the paperwork.',
    body: 'Export the diagram, the address plan, port maps and a rack-by-rack parts list as a PDF, an image, a document, or one .nexmap file anyone can open.',
  },
] as const;

/** A felt-pen mark drawn in VectorCraft (scripts/home-art.py); purely decorative. */
function Pen({ mark, className }: { mark: PenMark; className?: string }) {
  return (
    <svg
      className={className}
      viewBox={mark.viewBox}
      aria-hidden="true"
      focusable="false"
    >
      <path d={mark.d} fill="currentColor" />
    </svg>
  );
}

/** An RJ45 jack with a link light: the entry buttons are ports you plug into. */
function Jack() {
  return (
    <svg className={styles.jack} viewBox="0 0 44 40" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="42" height="38" rx="5" className={styles.jackBody} />
      <path d="M9 31V13h7V8h12v5h7v18z" className={styles.jackHole} />
      <path
        d="M13 31v-6M17 31v-6M21 31v-6M25 31v-6M29 31v-6"
        className={styles.jackPins}
      />
      <circle cx="37" cy="7" r="2.4" className={styles.jackLed} />
    </svg>
  );
}

/**
 * The home screen: what a visitor sees before a design is open.
 *
 * "From the room to the map." One page on drafting paper. The two designers are
 * ports to plug into, at the top, before anything moves. Beside them sits a small
 * 3D model of a comms room; scrolling flattens it into the network diagram, pulls
 * a cable to show what goes dark, then frames it as a drawing sheet: draw, test,
 * document. Scrolling is smoothed with Lenis; with motion off the page is static
 * and scrolls natively.
 *
 * Contract kept for the e2e suite: role="dialog" aria-label="Choose a designer",
 * exactly one button whose name contains "Network Designer" and one for "Rack
 * Designer", and one button named "Open a .nexmap file".
 */
export function DesignerChooser({
  onPick,
  onOpen,
  onStart,
  onBoth,
  theme,
  onToggleTheme,
}: {
  onPick: (mode: DesignerMode) => void;
  onOpen?: () => void;
  /** Start from a ready-made network or rack. */
  onStart?: (start: ProjectStart) => void;
  /** Start a project with racks and a diagram. */
  onBoth?: () => void;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
}) {
  const [launchOpen, setLaunchOpen] = useState(false);
  const [reelOpen, setReelOpen] = useState(false);
  const [status, setStatus] = useState<SiteSceneStatus | null>(null);
  /** The test result, spoken only when the visitor asked for it (not on scrolling past). */
  const [spoken, setSpoken] = useState('');
  const askedRef = useRef(false);
  const firstPortRef = useRef<HTMLButtonElement>(null);

  // The keyboard starts on the main way in, without dragging a short screen down to it.
  useEffect(() => {
    firstPortRef.current?.focus({ preventScroll: true });
  }, []);

  const rootRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const storyRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const spineRef = useRef<HTMLDivElement>(null);
  const stepRefs = useRef<(HTMLElement | null)[]>([]);
  const templatesRef = useRef<HTMLElement>(null);
  const sceneRef = useRef<SiteSceneHandle>(null);
  /** The free part of the drawing sheet: the model moves into it at the last stop. */
  const sheetAreaRef = useRef<HTMLDivElement>(null);
  /** The scroll story position, 0 (hero) to 3; the scene reads it on every frame it draws. */
  const stageRef = useRef(0);

  const motion = useHomeMotion();
  const { scrollToEl } = useSmoothScroll(rootRef, pageRef, motion !== 'off');

  const actions = useMemo<LaunchAction[]>(() => {
    const list: LaunchAction[] = [
      {
        id: 'network',
        label: 'Network Designer',
        hint: 'Draw and check a network',
        icon: 'connect',
        run: () => onPick('network'),
      },
      {
        id: 'rack',
        label: 'Rack Designer',
        hint: 'Lay out a rack',
        icon: 'rack',
        run: () => onPick('rack'),
      },
    ];
    if (onOpen)
      list.push({
        id: 'open',
        label: 'Open a .nexmap file',
        hint: 'Resume a saved project',
        icon: 'open-file',
        run: () => onOpen(),
      });
    if (onBoth)
      list.push({
        id: 'both',
        label: 'Racks and a diagram in one project',
        hint: 'Start with both',
        icon: 'fabric',
        run: () => onBoth(),
      });
    if (onStart) {
      for (const t of TEMPLATES) {
        if (t.key === 'blank') continue;
        list.push({
          id: `template-${t.key}`,
          label: t.name,
          hint: 'Ready-made network',
          icon: 'connect',
          run: () => onStart({ what: 'network', template: t.key }),
        });
      }
      for (const t of RACK_TEMPLATES)
        list.push({
          id: `rack-${t.id}`,
          label: t.label,
          hint: 'Ready-made rack',
          icon: 'rack',
          run: () => onStart({ what: 'rack', template: t.id }),
        });
    }
    if (onToggleTheme)
      list.push({
        id: 'theme',
        label: theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
        hint: 'Appearance',
        icon: 'theme',
        run: () => onToggleTheme(),
      });
    return list;
  }, [onPick, onOpen, onStart, onBoth, onToggleTheme, theme]);

  // ⌘K / Ctrl+K opens quick launch here, as it does in the editor.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!reelOpen) setLaunchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [reelOpen]);

  // Scroll story: turn the scroll position into the scene's stage and the cable's
  // progress. Written straight to the DOM, so scrolling never re-renders React.
  useEffect(() => {
    const root = rootRef.current;
    const story = storyRef.current;
    if (!root || !story) return;
    let anchors: number[] = [];

    const middle = (el: HTMLElement | null, rootTop: number): number | null => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return r.top - rootTop + root.scrollTop + r.height / 2;
    };

    const apply = () => {
      const y = root.scrollTop + root.clientHeight / 2;
      const stage = stageAt(y, anchors);
      stageRef.current = stage;
      // The scene draws on demand: a stage that moved without a scroll (a relayout)
      // would otherwise wait for the next one.
      sceneRef.current?.wake();
      root.style.setProperty('--stage', stage.toFixed(3));
      root.style.setProperty('--story', storyProgress(y, anchors).toFixed(4));
      root.dataset.stage = String(Math.round(stage));
      root.dataset.scrolled = root.scrollTop > 4 ? 'true' : 'false';
    };

    const measure = () => {
      const rootTop = root.getBoundingClientRect().top;
      const mids = [heroRef.current, ...stepRefs.current].map((el) =>
        middle(el, rootTop),
      );
      anchors = mids.filter((n): n is number => n !== null);
      // The cable runs from the hero's node to the last step's node.
      const spine = spineRef.current;
      const first = anchors[0];
      const last = anchors[anchors.length - 1];
      if (spine && first !== undefined && last !== undefined) {
        const storyTop = story.getBoundingClientRect().top - rootTop + root.scrollTop;
        spine.style.top = `${first - storyTop}px`;
        spine.style.height = `${Math.max(0, last - first)}px`;
      }
      apply();
    };

    measure();
    root.addEventListener('scroll', apply, { passive: true });
    const ro = new ResizeObserver(measure);
    ro.observe(story);
    ro.observe(root);
    return () => {
      root.removeEventListener('scroll', apply);
      ro.disconnect();
    };
  }, []);

  const onStatus = useCallback((s: SiteSceneStatus) => setStatus(s), []);
  const failed = status?.failedLink ?? null;
  const cutCable = () => {
    askedRef.current = true;
    sceneRef.current?.failNext();
  };
  const repair = () => {
    if (!failed) return;
    askedRef.current = true;
    sceneRef.current?.heal();
  };

  const cutOff = status?.cutOff ?? [];
  const statusLine = !status
    ? ''
    : status.failedLink
      ? cutOff.length > 0
        ? `${status.failedLabel ?? 'A link'} is cut. ${cutOff.length} of ${status.total} devices lose their way out: ${cutOff.join(', ')}.`
        : `${status.failedLabel ?? 'A link'} is cut. Nothing goes dark: there is a second path.`
      : `Every cable is up. All ${status.total} devices can reach the internet.`;

  useEffect(() => {
    if (!askedRef.current) return;
    askedRef.current = false;
    setSpoken(statusLine);
  }, [statusLine]);

  return (
    <div
      ref={rootRef}
      className={styles.root}
      role="dialog"
      aria-label="Choose a designer"
      data-stage="0"
      data-motion-level={motion}
    >
      <div ref={pageRef} className={styles.page}>
        <header className={styles.topbar}>
          <NexMapLogo size={30} />
          <div className={styles.topbarRight}>
            <span className={styles.localChip}>
              <span className={styles.localDot} aria-hidden="true" />
              Runs on this device
            </span>
            <span className={styles.version}>v{APP_VERSION}</span>
            {onToggleTheme && (
              <button
                className={styles.iconBtn}
                onClick={onToggleTheme}
                aria-label={
                  theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
                }
                title="Toggle theme"
              >
                <NexIcon name="theme" />
              </button>
            )}
          </div>
        </header>

        <main>
          <div ref={storyRef} className={styles.story}>
            {/* The cable: it runs down the story and the signal follows the scroll. */}
            <div ref={spineRef} className={styles.spine} aria-hidden="true">
              <span className={styles.spineFill} />
              <span className={styles.spineSignal} />
            </div>

            <div className={styles.sceneCol}>
              <Suspense fallback={null}>
                <SiteScene
                  ref={sceneRef}
                  stageRef={stageRef}
                  className={styles.scene}
                  docFrameRef={sheetAreaRef}
                  onStatus={onStatus}
                />
              </Suspense>
              <div className={styles.sheet} aria-hidden="true">
                <div className={styles.sheetBox}>
                  <div ref={sheetAreaRef} className={styles.sheetArea} />
                  <div className={styles.sheetFrame} />
                  <dl className={styles.titleBlock}>
                    <div className={styles.tbWide}>
                      <dt>Project</dt>
                      <dd>Small office, ground floor</dd>
                    </div>
                    <div>
                      <dt>Drawn by</dt>
                      <dd>You</dd>
                    </div>
                    <div>
                      <dt>Checked by</dt>
                      <dd>NexMap</dd>
                    </div>
                    <div>
                      <dt>Sheet</dt>
                      <dd>1 of 1</dd>
                    </div>
                    <div>
                      <dt>Kept on</dt>
                      <dd>This device</dd>
                    </div>
                    <div>
                      <dt>Rev</dt>
                      <dd>v{APP_VERSION}</dd>
                    </div>
                  </dl>
                </div>
              </div>
              <p className={styles.figCaption} aria-hidden="true">
                <span data-fig="0">Fig. 1 — the room</span>
                <span data-fig="1">Fig. 2 — the map</span>
                <span data-fig="2">Fig. 3 — the test</span>
                <span data-fig="3">Fig. 4 — the paperwork</span>
              </p>
              <p className={styles.tryIt} aria-hidden="true">
                <Pen mark={PEN_MARKS.arrow} className={styles.tryItArrow} />
                Click a cable to cut it
              </p>
            </div>

            <section ref={heroRef} className={styles.hero} aria-labelledby="home-title">
              <p className={`${styles.eyebrow} ${styles.reveal}`}>
                Sheet 01 · Network &amp; rack design
              </p>
              <h1
                id="home-title"
                className={`${styles.headline} ${styles.reveal}`}
                style={{ animationDelay: '60ms' }}
              >
                Draw it{' '}
                <span className={styles.penWord}>
                  before
                  <Pen mark={PEN_MARKS.underline} className={styles.penUnderline} />
                </span>{' '}
                you build it.
              </h1>
              <p
                className={`${styles.sub} ${styles.reveal}`}
                style={{ animationDelay: '120ms' }}
              >
                NexMap has two drawing boards: one for networks and one for racks. Use
                either, or both in one project. It checks your work as you draw and writes
                the documentation. Everything stays on this device.
              </p>

              <div
                className={`${styles.ports} ${styles.reveal}`}
                style={{ animationDelay: '180ms' }}
              >
                <button
                  className={styles.port}
                  ref={firstPortRef}
                  onClick={() => onPick('network')}
                >
                  <span className={styles.portSilk} aria-hidden="true">
                    Port 1 · Topology
                  </span>
                  <Jack />
                  <span className={styles.portTitle}>Network Designer</span>
                  <span className={styles.portDesc}>
                    Draw a network and check it as you go
                  </span>
                  <span className={styles.portGo} aria-hidden="true">
                    <NexIcon name="arrow-up" />
                  </span>
                </button>
                <button className={styles.port} onClick={() => onPick('rack')}>
                  <span className={styles.portSilk} aria-hidden="true">
                    Port 2 · Elevation
                  </span>
                  <Jack />
                  <span className={styles.portTitle}>Rack Designer</span>
                  <span className={styles.portDesc}>
                    Lay out a rack and cable it. No diagram needed
                  </span>
                  <span className={styles.portGo} aria-hidden="true">
                    <NexIcon name="arrow-up" />
                  </span>
                </button>
              </div>

              <div
                className={`${styles.minor} ${styles.reveal}`}
                style={{ animationDelay: '240ms' }}
              >
                {onOpen && (
                  <button className={styles.minorBtn} onClick={onOpen}>
                    <NexIcon name="open-file" />
                    Open a .nexmap file
                  </button>
                )}
                {onStart && (
                  <button
                    className={styles.minorBtn}
                    onClick={() => scrollToEl(templatesRef.current, -56)}
                  >
                    <NexIcon name="new-file" />
                    Start from a template
                  </button>
                )}
                {onBoth && (
                  <button className={styles.minorBtn} onClick={onBoth}>
                    <NexIcon name="fabric" />
                    Design both
                  </button>
                )}
                <button
                  className={styles.minorBtn}
                  onClick={() => setLaunchOpen(true)}
                  aria-haspopup="dialog"
                >
                  <NexIcon name="search" />
                  Search
                  <kbd className={styles.kbd} aria-hidden="true">
                    {IS_MAC ? '⌘K' : 'Ctrl K'}
                  </kbd>
                </button>
              </div>

              <button
                className={`${styles.scrollCue} ${styles.reveal}`}
                style={{ animationDelay: '320ms' }}
                onClick={() => scrollToEl(stepRefs.current[0] ?? null, -56)}
              >
                <NexIcon name="arrow-down" />
                See how it works
              </button>
            </section>

            {STEPS.map((step, i) => (
              <section
                key={step.tag}
                ref={(el) => {
                  stepRefs.current[i] = el;
                }}
                className={styles.step}
                data-step={i + 1}
                aria-labelledby={`home-step-${i + 1}`}
              >
                <p className={styles.stepTag}>
                  <span className={styles.stepNo}>0{i + 1}</span>
                  {step.tag}
                </p>
                <h2 id={`home-step-${i + 1}`} className={styles.stepTitle}>
                  {step.title}
                </h2>
                <p className={styles.stepBody}>{step.body}</p>

                {i === 1 && (
                  <div className={styles.test}>
                    <div className={styles.testBtns}>
                      <button
                        className={styles.testBtn}
                        onClick={cutCable}
                      >
                        Cut another cable
                      </button>
                      <button
                        className={styles.testBtn}
                        onClick={repair}
                        aria-disabled={!failed}
                      >
                        Repair it
                      </button>
                    </div>
                    <p className={styles.testStatus} data-dark={cutOff.length > 0}>
                      {cutOff.length > 0 && (
                        <Pen mark={PEN_MARKS.cross} className={styles.testMark} />
                      )}
                      {status && cutOff.length === 0 && (
                        <Pen mark={PEN_MARKS.tick} className={styles.testMarkOk} />
                      )}
                      <span data-testid="test-result">{statusLine}</span>
                    </p>
                    <p className={styles.srOnly} role="status">
                      {spoken}
                    </p>
                  </div>
                )}

                {i === 2 && (
                  <ul className={styles.outputs}>
                    <li>PDF</li>
                    <li>SVG · PNG</li>
                    <li>HTML · Markdown</li>
                    <li>CSV</li>
                    <li>.nexmap</li>
                  </ul>
                )}
              </section>
            ))}
          </div>

          {onStart && (
            <section
              ref={templatesRef}
              className={styles.templates}
              aria-labelledby="home-templates"
            >
              <p className={styles.stepTag}>
                <span className={styles.stepNo}>04</span>
                Or skip the blank page
              </p>
              <h2 id="home-templates" className={styles.stepTitle}>
                Start from one that is already drawn.
              </h2>
              {TEMPLATE_SECTIONS.map((cat) => {
                const items = TEMPLATES.filter((t) => t.category === cat);
                if (items.length === 0) return null;
                return (
                  <div key={cat} className={styles.templateGroup}>
                    <h3 className={styles.templateGroupTitle}>
                      Networks · {CATEGORY_LABEL[cat]}
                    </h3>
                    <div className={styles.templateGrid}>
                      {items.map((t) => (
                        <button
                          key={t.key}
                          className={styles.template}
                          onClick={() => onStart({ what: 'network', template: t.key })}
                        >
                          <strong>{t.name}</strong>
                          <span>{t.description}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
              {([
                ['Racks · Several rooms', templatesByTier('site')],
                ['Racks · One cabinet', RACK_TEMPLATES.filter((t) => t.tier !== 'site')],
              ] as const).map(([title, items]) => (
              <div key={title} className={styles.templateGroup}>
                <h3 className={styles.templateGroupTitle}>{title}</h3>
                <div className={styles.templateGrid}>
                  {items.map((t) => (
                    <button
                      key={t.id}
                      className={styles.template}
                      onClick={() => onStart({ what: 'rack', template: t.id })}
                    >
                      <strong>{t.label}</strong>
                      <span>{t.hint}</span>
                    </button>
                  ))}
                </div>
              </div>
              ))}
            </section>
          )}

          <section className={styles.local} aria-labelledby="home-local">
            <div className={styles.localText}>
              <p className={styles.stepTag}>
                <span className={styles.stepNo}>05</span>
                Read the label
              </p>
              <h2 id="home-local" className={styles.stepTitle}>
                Nothing leaves this device.
              </h2>
              <p className={styles.stepBody}>
                No sign-in, no server, no tracking. NexMap is a web page that keeps
                working with the network cable unplugged, which seems right for a network
                tool.
              </p>
              <button className={styles.reelBtn} onClick={() => setReelOpen(true)}>
                <span className={styles.reelPlay} aria-hidden="true" />
                See NexMap in motion
              </button>
            </div>
            <dl className={styles.plate} aria-label="NexMap rating plate">
              <div className={styles.plateHead}>
                <dt>NexMap</dt>
                <dd>Model v{APP_VERSION}</dd>
              </div>
              <div>
                <dt>Account</dt>
                <dd>None</dd>
              </div>
              <div>
                <dt>Cloud</dt>
                <dd>None</dd>
              </div>
              <div>
                <dt>Uploads</dt>
                <dd>None</dd>
              </div>
              <div>
                <dt>Works offline</dt>
                <dd>Yes</dd>
              </div>
              <div>
                <dt>Your files</dt>
                <dd>On this device</dd>
              </div>
            </dl>
          </section>
        </main>

        <footer className={styles.foot}>
          <NexMapLogo size={22} />
          <span className={styles.footNote}>
            <NexIcon name="save" /> Your data never leaves this device
          </span>
          <button className={styles.minorBtn} onClick={() => scrollToEl(pageRef.current)}>
            <NexIcon name="arrow-up" />
            Back to the top
          </button>
        </footer>
      </div>

      {launchOpen && (
        <DeckLauncher actions={actions} onClose={() => setLaunchOpen(false)} />
      )}
      {reelOpen && <ReelLightbox onClose={() => setReelOpen(false)} />}
    </div>
  );
}
