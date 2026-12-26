import { emptyPicker } from '@/lib/emptyPicker';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppShell } from './ui/shell/AppShell';
import { PasswordPrompt } from './ui/dialogs/PasswordDialog';
import { askNewLock, unlock } from './persistence/passwordPrompt';
import { canProtect } from './persistence/vault';
import { MoreMenu } from './ui/shell/MoreMenu';
import { rackPaletteCommands, runRackAction } from '@/rack/rackCommands';
import { onDialogRequest, requestDialog } from './ui/appEvents';
import { FirstRun, shouldShowFirstRun } from './ui/firstrun/FirstRun';
import { buildStart, type ProjectKind, type ProjectStart } from './ui/firstrun/projectStart';
import { ErrorBoundary } from './ui/shell/ErrorBoundary';
import { RecoveryDialog } from './ui/dialogs/RecoveryDialog';
import { usePasteToCanvas } from './io/import/usePasteToCanvas';
import { ViewSwitcher } from './ui/ViewSwitcher';
import { DesignerChooser, type DesignerMode } from './ui/DesignerChooser';
import { openingDesigner, projectSides } from './model/projectKind';
import { lastDesigner, rememberDesigner } from './lib/lastDesigner';
import { UnsavedChangesDialog, type UnsavedChoice } from './ui/dialogs/UnsavedChangesDialog';
import { CommandPalette, type PaletteCommand } from './ui/CommandPalette';
import {
  countedDevices,
  customRuleLabel,
  evaluateCustomRules,
  findRestated,
  hasMinimum,
  isCustomRuleRestorable,
  namingCanGenerate,
  plays,
  violationTodo,
} from '@/model/invariants';
import { parseRuleIntent } from '@/model/ruleIntent';
import { suggestRules } from '@/model/ruleSuggest';
import { loadRulesFile, saveRulesFile } from '@/ui/rulesFileActions';
import { ruleFixes } from '@/model/ruleStakes';
import type { CustomRuleSpec } from '@/model/types';
import { keyboardRouter } from './input/router';
import { useGuided } from './ui/guided';
import { useQuietChrome } from './ui/useQuietChrome';
import { ValidationAnnouncer } from './ui/ValidationAnnouncer';
import { setFx, useFx } from './fx/fx';
import { preloadSprites } from './canvas/sprites';
import { WEBSITE } from './lib/links';
import { readPref, writePref } from './lib/prefs';
import { keys } from './lib/platform';
import { toggleTheme, useResolvedTheme } from './lib/settings';
import { installTooltips } from './ui/tooltip';
import {
  ReadOnlyBanner,
  ReadOnlyGate,
  ErrorToast,
  NoticeToast,
} from './ui/dialogs/ReadOnlyBanner';
import { NexIcon } from './ui/icons/NexIcon';
import { LogoCorner, TitleLogo } from './ui/logo/LogoPlaces';
import { newsDue, rememberVersion, type NewsDue } from './news/due';
import { isDue, markSeen, useTour, type TourKey } from './tour/tour';
import { lastDefaultLogo, readDefaultLogo } from './persistence/defaultLogo';
import { useProjectStore } from './store/projectStore';
import {
  usePersistence,
  type ConfirmReplace,
  type PickedFile,
} from './persistence/usePersistence';
import { startAutoSnapshots } from './persistence/autoSnapshot';
import { canOpenPicker } from './persistence/fsaccess';
import { severityRank } from './model/validate';
import { defaultDeviceName } from './model/schema';
import { NO_SITE, sitesOf, usefulLevel } from './model/sites';
import { QUICK_CREATE_TYPES } from './canvas/QuickCreateMenu';
import { colourCommands } from './canvas/colour/colourCommands';
import { TEMPLATES } from './model/templates';
import shell from './ui/shell/AppShell.module.css';

// Code-split (#44). The launch screen needs none of these: each designer, the
// network panels, the perf harness and every on-demand dialog load as their own
// chunks. They are prefetched once the launch screen is idle (prefetchEditor), so
// picking a designer doesn't wait on the network, and the service worker precaches
// every chunk, so they open offline too.
const loadCanvas = () => import('./canvas/Canvas');
const loadRack = () => import('./rack/RackDesigner');
const loadLeft = () => import('./ui/LeftSidebar/LeftPanel');
const loadInspector = () => import('./ui/Inspector/Inspector');
const loadBottom = () => import('./ui/BottomPanel/BottomPanel');
const Canvas = lazy(() => loadCanvas().then((m) => ({ default: m.Canvas })));
const RackDesigner = lazy(() => loadRack().then((m) => ({ default: m.RackDesigner })));
const LeftPanel = lazy(() => loadLeft().then((m) => ({ default: m.LeftPanel })));
const Inspector = lazy(() => loadInspector().then((m) => ({ default: m.Inspector })));
const BottomPanel = lazy(() => loadBottom().then((m) => ({ default: m.BottomPanel })));
const PerfHarness = lazy(() =>
  import('./perf/PerfHarness').then((m) => ({ default: m.PerfHarness })),
);
const ImportDialog = lazy(() =>
  import('./ui/dialogs/ImportDialog').then((m) => ({ default: m.ImportDialog })),
);
const ExportDialog = lazy(() =>
  import('./ui/dialogs/ExportDialog').then((m) => ({ default: m.ExportDialog })),
);
const NexTextDialog = lazy(() =>
  import('./ui/dialogs/NexTextDialog').then((m) => ({ default: m.NexTextDialog })),
);
const ShortcutsDialog = lazy(() =>
  import('./ui/dialogs/ShortcutsDialog').then((m) => ({ default: m.ShortcutsDialog })),
);
const SettingsDialog = lazy(() =>
  import('./ui/dialogs/SettingsDialog').then((m) => ({ default: m.SettingsDialog })),
);
const AboutDialog = lazy(() =>
  import('./ui/dialogs/AboutDialog').then((m) => ({ default: m.AboutDialog })),
);
const OutlineDialog = lazy(() =>
  import('./ui/dialogs/OutlineDialog').then((m) => ({ default: m.OutlineDialog })),
);
const SubnetCalcDialog = lazy(() =>
  import('./ui/dialogs/SubnetCalcDialog').then((m) => ({ default: m.SubnetCalcDialog })),
);
const HistoryDialog = lazy(() =>
  import('./ui/dialogs/HistoryDialog').then((m) => ({ default: m.HistoryDialog })),
);
const CompareDialog = lazy(() =>
  import('./ui/dialogs/CompareDialog').then((m) => ({ default: m.CompareDialog })),
);
const SafeCopyDialog = lazy(() =>
  import('./ui/dialogs/SafeCopyDialog').then((m) => ({ default: m.SafeCopyDialog })),
);
const loadWhatsNew = () => import('./news/WhatsNewDialog');
const WhatsNewDialog = lazy(() => loadWhatsNew().then((m) => ({ default: m.WhatsNewDialog })));
const loadTour = () => import('./tour/TourCard');
const TourCard = lazy(() => loadTour().then((m) => ({ default: m.TourCard })));
const LogoDialog = lazy(() => import('./ui/logo/LogoDialog').then((m) => ({ default: m.LogoDialog })));
const LabelDialog = lazy(() => import('./labels/LabelDialog').then((m) => ({ default: m.LabelDialog })));
const SitesOverview = lazy(() => import('./ui/sites/SitesOverview').then((m) => ({ default: m.SitesOverview })));
const TidySitesDialog = lazy(() => import('./ui/sites/TidySitesDialog').then((m) => ({ default: m.TidySitesDialog })));
const JoinRequest = lazy(() => import('./ui/JoinRequest').then((m) => ({ default: m.JoinRequest })));
const PortEditor = lazy(() => import('./ui/ports/PortEditor').then((m) => ({ default: m.PortEditor })));
const RackGearDialog = lazy(() => import('./ui/sites/RackGearDialog').then((m) => ({ default: m.RackGearDialog })));
const DeviceConfigsDialog = lazy(() =>
  import('./ui/dialogs/DeviceConfigsDialog').then((m) => ({ default: m.DeviceConfigsDialog })),
);

/** Warm both designers' chunks in idle time, once per page. */
let prefetched = false;
function prefetchEditor(): void {
  if (prefetched) return;
  prefetched = true;
  const go = () => {
    // Both designers' main chunks first, so either tile is ready soonest.
    for (const load of [loadCanvas, loadRack, loadLeft, loadInspector, loadBottom])
      void load().catch(() => {});
  };
  // Soon after the launch screen paints: on a slow link the chunks need that head
  // start to be there by the time someone has picked a designer.
  if ('requestIdleCallback' in window) window.requestIdleCallback(go, { timeout: 200 });
  else setTimeout(go, 50);
}

// A returning visitor skips the launch screen into their last designer: start that
// chunk now, in parallel with the first render, rather than after it.
{
  const remembered = readPref('nexmap.mode');
  if (remembered === 'rack') void loadRack().catch(() => {});
  else if (remembered === 'network')
    for (const load of [loadCanvas, loadLeft, loadInspector, loadBottom]) void load().catch(() => {});
}

/** What the canvas area shows while a designer's chunk is still arriving. */
function DesignerLoading() {
  return (
    <div
      role="status"
      style={{
        display: 'grid',
        placeItems: 'center',
        height: '100%',
        color: 'var(--chrome-fg-muted)',
        fontSize: 13,
      }}
    >
      Loading designer…
    </div>
  );
}

function ValidationSummary() {
  const issues = useProjectStore((s) => s.issues);
  if (issues.length === 0) return <span>No issues</span>;
  const worst = issues.reduce(
    (max, i) => (severityRank(i.severity) > severityRank(max) ? i.severity : max),
    'info' as (typeof issues)[number]['severity'],
  );
  const color =
    worst === 'error' || worst === 'critical' ? 'var(--sev-error)' : 'var(--sev-warn)';
  return (
    <span style={{ color }}>
      {issues.length} issue{issues.length === 1 ? '' : 's'}
    </span>
  );
}

function EditableTitle() {
  const name = useProjectStore((s) => s.projectName);
  const dirty = useProjectStore((s) => s.dirty);
  const rename = useProjectStore((s) => s.renameProject);
  const endEdit = useProjectStore((s) => s.endEdit);
  const readOnly = useProjectStore((s) => s.readOnly);
  return (
    <div className={shell.titleEdit}>
      <TitleLogo />
      <input
        className={shell.titleInput}
        value={name}
        aria-label="Project name"
        readOnly={readOnly}
        onChange={(e) => {
          if (!readOnly) rename(name, e.target.value);
        }}
        onBlur={endEdit}
      />
      {dirty && <span className={shell.dirtyDot} title="Unsaved changes" />}
    </div>
  );
}

const projectId = () => useProjectStore.getState().getDocument().project.id;

export function App() {
  const theme = useResolvedTheme();
  const effects = useFx();
  const [view, setView] = useState<'editor' | 'perf'>('editor');
  const [firstRunDone, setFirstRunDone] = useState(false);
  const [importing, setImporting] = useState<{ text?: string } | null>(null);
  const [nexText, setNexText] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [presentation, setPresentation] = useState(false);
  const [showPages, setShowPages] = useState(false);
  const [mode, setMode] = useState<DesignerMode | null>(() => {
    const m = readPref('nexmap.mode');
    return m === 'rack' || m === 'network' ? m : null;
  });
  /** The New window over the open project, and which kind it starts on. */
  const [newAsk, setNewAsk] = useState<ProjectKind | null>(null);
  /** The open save/discard/cancel question, if any (#19). */
  const [unsavedAsk, setUnsavedAsk] = useState<{
    action: string;
    resolve: (choice: UnsavedChoice) => void;
  } | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [showOutline, setShowOutline] = useState(false);
  const [subnetCalc, setSubnetCalc] = useState<{ cidr?: string } | null>(null);
  const [showCompare, setShowCompare] = useState(false);
  const [labels, setLabels] = useState<{ rackId?: string; areaId?: string } | null>(null);
  const [configs, setConfigs] = useState<{ deviceId?: string } | null>(null);
  const [siteDialog, setSiteDialog] = useState<'tidy-sites' | 'rack-gear' | null>(null);
  /** The cable or connection to put something in between of, and the device whose ports are open. */
  const [join, setJoin] = useState<{ cableId?: string; linkId?: string } | null>(null);
  const [portsOf, setPortsOf] = useState<{ deviceId: string; others?: readonly string[] } | null>(null);
  const [safeCopy, setSafeCopy] = useState(false);
  const [showLogo, setShowLogo] = useState(false);
  /** What's new: at the first start of a newer version, once its notes have come, or from the menu. */
  const [due, setDue] = useState<NewsDue | null>(() => {
    const now = newsDue();
    // Somebody who knows the app needs no welcome. The menu has the tours all the same.
    if (now) markSeen('diagram', 'racks');
    return now === 'later' ? null : now;
  });
  const [news, setNews] = useState<{ before: string | null } | null>(null);
  useEffect(() => {
    if (!due) {
      // A first visit, or nothing new: from here on this version is the one that ran before.
      if (newsDue() === null) rememberVersion();
      return;
    }
    let live = true;
    void loadWhatsNew()
      .then(
        // Written down first: where that doesn't last, it would come at every start.
        () => live && rememberVersion() && setNews(due),
        () => undefined, // offline without its file: the next start tries again
      )
      .finally(() => live && setDue(null));
    return () => void (live = false);
  }, [due]);
  const newsDialog = news && (
    <Suspense fallback={null}>
      <WhatsNewDialog
        before={news.before}
        onClose={() => setNews(null)}
        onTour={(key) => {
          setNews(null);
          void takeTour(key);
        }}
      />
    </Suspense>
  );
  /** Nothing else asks for anything while the notes are on their way or open. */
  const telling = due !== null || news !== null;
  const [showHistory, setShowHistory] = useState(false);
  // Panels (the IP Plan's "Subnet calculator" button) ask for a dialog by event,
  // since App owns the dialogs but doesn't pass props that deep.
  useEffect(
    () =>
      onDialogRequest((r) => {
        if (r.dialog === 'subnet-calc') setSubnetCalc({ cidr: r.cidr });
        else if (r.dialog === 'compare') setShowCompare(true);
        else if (r.dialog === 'labels') setLabels({ rackId: r.rackId, areaId: r.areaId });
        else if (r.dialog === 'configs') setConfigs({ deviceId: r.deviceId });
        else if (r.dialog === 'logo') setShowLogo(true);
        else if (r.dialog === 'history') setShowHistory(true);
        else if (r.dialog === 'new') setNewAsk('network');
        else if (r.dialog === 'tidy-sites' || r.dialog === 'rack-gear') setSiteDialog(r.dialog);
        else if (r.dialog === 'join') setJoin({ cableId: r.cableId, linkId: r.linkId });
        else if (r.dialog === 'ports' && r.deviceId) setPortsOf({ deviceId: r.deviceId, others: r.deviceIds });
        else if (r.dialog === 'import') setImporting({ text: r.text });
      }),
    [],
  );
  const canUndo = useProjectStore((s) => s.canUndo);
  const canRedo = useProjectStore((s) => s.canRedo);
  const undo = useProjectStore((s) => s.undo);
  const redo = useProjectStore((s) => s.redo);
  const runValidation = useProjectStore((s) => s.runValidation);
  const flash = useProjectStore((s) => s.flash);
  const siteLevel = useProjectStore((s) => s.siteLevel);
  const docRevision = useProjectStore((s) => s.docRevision);

  const persistence = usePersistence();
  const recoverable = persistence.recoverable.length > 0;
  const untouched = docRevision === 0;

  /**
   * The document a tour may come to by itself: one begun here, not one that was opened, which is
   * there for a reason. The project the app starts with is one until something is opened.
   */
  const [begun, setBegun] = useState<number | null>(() => useProjectStore.getState().docIdentity);
  const identity = useProjectStore((s) => s.docIdentity);
  const rackCount = useProjectStore((s) => s.racksAll().length);
  const touring = useTour((s) => s.key);
  const onSample = useTour((s) => s.sample);
  /** Where the tour from the menu began, to go back there. */
  const beforeTour = useRef<{ mode: DesignerMode | null; firstRunDone: boolean } | null>(null);

  const endTour = useCallback(() => {
    if (useProjectStore.getState().sample) {
      useProjectStore.getState().closeSample();
      if (beforeTour.current) {
        setMode(beforeTour.current.mode);
        setFirstRunDone(beforeTour.current.firstRunDone);
      }
    }
    beforeTour.current = null;
    useTour.getState().end();
  }, []);

  /** A tour asked for: on a sample, with the open project waiting behind it as it is. */
  async function takeTour(key: TourKey) {
    endTour();
    let made = false;
    try {
      const [{ openSampleOf }] = await Promise.all([import('./tour/sample'), loadTour()]);
      if (useProjectStore.getState().readOnly) {
        useProjectStore.getState().setFlash('This project is open in another tab, so there is nothing to try here. Start a new project first.');
        return;
      }
      made = openSampleOf(key);
    } catch {
      useProjectStore.getState().closeSample();
      useProjectStore.getState().setFlash('The tour could not be loaded. Check the connection and try again.');
    }
    if (!made) return;
    beforeTour.current = { mode, firstRunDone };
    setNewAsk(null);
    setPresentation(false);
    setFirstRunDone(true);
    setMode(key === 'diagram' ? 'network' : 'rack'); // not remembered: it is not where they work
    useTour.getState().begin(key, true);
  }

  // What the project is about, for what each designer offers. The rules live beside the model.
  const rev = useProjectStore((s) => s.rev);
  const declaredRules = useProjectStore((s) => s.invariantsEnabled.size + s.customRules.length);
  const sides = useMemo(() => {
    void rev;
    const st = useProjectStore.getState();
    const found = projectSides({
      devices: st.devicesAll(),
      links: st.linksAll(),
      objects: st.objectsAll(),
      subnets: st.subnetsAll(),
      vlans: st.vlansAll(),
      racks: st.racksAll(),
      rackCables: st.rackCablesAll(),
    });
    return { ...found, network: found.network || declaredRules > 0 };
  }, [rev, declaredRules]);
  /** The project has only this designer's side: the other one is something to add, not to go back to. */
  const addsSide = mode === 'rack' ? sides.rack && !sides.network : sides.network && !sides.rack;
  const switchLabel =
    mode === 'rack'
      ? addsSide ? 'Add a network diagram' : 'Open in Network designer'
      : addsSide ? 'Add racks' : 'Open in Rack designer';
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Another document took the place of the one the tour was about.
  const touredDoc = useTour((s) => s.doc);
  useEffect(() => {
    if (touring && touredDoc !== identity) useTour.getState().end();
  }, [identity, touring, touredDoc]);

  // The first design and the first rack get a tour, once each, a moment after they are there.
  const welcome: TourKey | null = mode === 'rack' ? (rackCount > 0 ? 'racks' : null) : mode === 'network' ? 'diagram' : null;
  const isCalm =
    begun === identity && !touring && !recoverable && !telling && !newAsk && !presentation && persistence.draftsRead && !persistence.readOnly &&
    (mode === 'rack' || firstRunDone || docRevision > 0);
  useEffect(() => {
    if (!welcome || !isCalm || !isDue(welcome)) return;
    let live = true;
    const begin = () => {
      if (!live) return;
      // They are at something already, or have a window open: look again when that may be done.
      const { selection, flowMode, mode: tool } = useProjectStore.getState();
      const isBusy = selection.size > 0 || flowMode || tool !== 'select' || document.querySelector('[aria-modal="true"], [role="menu"], [data-tour="rack-pane-rack"][aria-selected="false"]');
      if (isBusy) return void (timer = setTimeout(begin, 1500));
      void loadTour().then(
        () => live && isDue(welcome) && useTour.getState().begin(welcome),
        () => undefined, // offline without its file: the next start tries again
      );
    };
    let timer = setTimeout(begin, 1200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [welcome, isCalm]);

  // The project the app starts with is a new one too, unless something else is opened first.
  useEffect(() => {
    const { docIdentity, seedLogo } = useProjectStore.getState();
    void readDefaultLogo().then((logo) => {
      if (logo && useProjectStore.getState().docIdentity === docIdentity) seedLogo(logo);
    });
  }, []);

  // Version history: automatic versions, in this browser only.
  useEffect(() => startAutoSnapshots(), []);

  // Paste-to-canvas: clipboard image → underlay, clipboard CSV → model objects.
  usePasteToCanvas();

  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 1500));
    idle(() => preloadSprites());
  }, []);

  // Hover/focus tooltips: one body-level singleton that auto-covers every control
  // carrying a title (migrated to data-tip on first hover). Immune to overflow clip.
  useEffect(() => installTooltips(), []);

  // Auto-dismiss the transient Conductor result banner after a few seconds.
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(
      () => useProjectStore.getState().setFlash(null),
      flash.includes(WEBSITE) ? 20_000 : 6000, // time to follow a link
    );
    return () => clearTimeout(t);
  }, [flash]);

  // Live validation: re-run debounced on any model change (the wedge — DA-DES-2.5).
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const unsub = useProjectStore.subscribe((s, prev) => {
      if (s.rev === prev.rev) return;
      clearTimeout(t);
      t = setTimeout(() => useProjectStore.getState().runValidation(), 300);
    });
    return () => {
      unsub();
      clearTimeout(t);
    };
  }, []);

  function doUndo() {
    undo();
    runValidation();
  }
  function doRedo() {
    redo();
    runValidation();
  }

  /**
   * Asked before a different document replaces the open one (#19): nothing to
   * ask when it's saved; otherwise Save (and go ahead only if that worked),
   * Discard (the pending autosave goes too), or Cancel (keep everything).
   */
  function confirmReplace(action: string): ConfirmReplace {
    return async () => {
      endTour(); // a sample gives way first: the question is about their own project
      if (!useProjectStore.getState().dirty) return true;
      const choice = await new Promise<UnsavedChoice>((resolve) =>
        setUnsavedAsk({ action, resolve }),
      );
      if (choice === 'cancel') return false;
      if (choice === 'discard') {
        persistence.dropPendingAutosave();
        return true;
      }
      return persistence.save();
    };
  }

  /** New asks what to design first; nothing is replaced until a starting point is picked. */
  function handleNew() {
    if (useProjectStore.getState().sample) endTour();
    void readDefaultLogo(); // another tab may have changed it
    if (mode) setNewAsk(mode); // the launch screen asks already
  }

  /** Work in this designer, and open the project in it next time. */
  function enter(m: DesignerMode) {
    setMode(m);
    writePref('nexmap.mode', m);
    rememberDesigner(projectId(), m);
  }

  function pickMode(m: DesignerMode) {
    setMode(m);
    writePref('nexmap.mode', m);
    // Rack jumps straight into its own empty state; network shows the template start screen.
    setFirstRunDone(m === 'rack');
  }

  /**
   * Same project, other designer (#54): the document, undo history, file and
   * draft all carry over — both designers edit one .nexmap. Starting a different
   * project is New. The launch chooser still offers either designer standalone.
   */
  function switchDesigner() {
    if (useProjectStore.getState().sample) return endTour();
    if (touring) endTour();
    enter(mode === 'rack' ? 'network' : 'rack');
    // Never cover the open project with the template gallery — but a pending
    // recovery decision stays up.
    if (!recoverable) setFirstRunDone(true);
  }

  /** A document was just opened: show it, in the designer it is about. */
  function enterOpened() {
    setFirstRunDone(true);
    setNewAsk(null);
    setBegun(null);
    enter(openingDesigner(useProjectStore.getState().getDocument(), lastDesigner(projectId()), mode));
  }

  /** Start a new project, from the New window or a ready-made design on the launch screen. */
  async function startProject(start: ProjectStart) {
    // Unsaved work from last time comes first on the launch screen: go in and let the
    // recovery prompt ask, rather than cover the draft with a template.
    if (mode === null && recoverable) {
      pickMode(start.what === 'rack' ? 'rack' : 'network');
      return;
    }
    if (!(await confirmReplace('starting a new project')())) return;
    const { doc, designer } = buildStart(start, new Date().toISOString());
    useProjectStore.getState().loadDoc(doc);
    const logo = lastDefaultLogo();
    if (logo) useProjectStore.getState().seedLogo(logo);
    persistence.leaveRecoverable();
    setFirstRunDone(true);
    setNewAsk(null);
    enter(designer);
    setBegun(useProjectStore.getState().docIdentity);
    if (start.what === 'network' && TEMPLATES.find((t) => t.key === start.template)?.guided) {
      useGuided.getState().start();
      useTour.getState().begin('repair');
      setBegun(null); // one thing at a time: the welcome comes with their own design
    }
  }

  /** Ask for the password of a protected file. Null when the user gives up or it is damaged. */
  async function unlockFile(text: string, fileName: string | null) {
    try {
      return await unlock(text, fileName);
    } catch (e) {
      useProjectStore.getState().setFlash((e as Error).message);
      return null;
    }
  }

  /** Give the open project a password, a new one, or none; then save, so the file has it too. */
  async function changeProtection(protect: boolean) {
    if (persistence.readOnly) return;
    if (!protect) {
      persistence.setLock(null);
      useProjectStore.getState().setFlash('Password removed. The file is unprotected from the next save.');
      return;
    }
    const lock = await askNewLock();
    if (!lock) return;
    persistence.setLock(lock);
    if (await persistence.save()) useProjectStore.getState().setFlash('Saved with a password. Older copies of the file are not protected.');
  }

  async function openPicked(picked: PickedFile) {
    const opened = await unlockFile(picked.text, picked.fileName);
    if (!opened) return;
    const file = { ...picked, ...opened };
    // Another copy of the project with unsaved work from last time: opening it would
    // overwrite that work, so (as with a template) the recovery prompt comes first.
    if (await persistence.replacesDraft(file)) {
      setNewAsk(null);
      if (mode === null) pickMode(openingDesigner(JSON.parse(file.text), null, null));
      useProjectStore
        .getState()
        .setFlash('This project has unsaved work from last time. Recover or discard it, then open the file again.');
      return;
    }
    if (await persistence.openFile(file, confirmReplace('opening another file'))) enterOpened();
  }

  /**
   * Open (toolbar, ⌘O, palette, launch screen): the native picker where there is
   * one, else the hidden file input — mounted on the launch screen too (#23).
   * The file is chosen and validated first; only a sound file prompts or replaces.
   */
  async function handleOpen() {
    if (canOpenPicker) {
      const picked = await persistence.pickFile();
      if (picked) await openPicked(picked);
    } else fileInputRef.current?.click();
  }

  async function openFromInput(file: File) {
    let text: string;
    try {
      text = await file.text();
    } catch {
      useProjectStore.getState().setFlash(`Could not read “${file.name}”. Nothing was opened.`);
      return;
    }
    await openPicked({ text, handle: null, fileName: file.name });
  }

  /** Go on with an autosaved copy, in the designer it is about. */
  async function recoverDraft(id: string) {
    if (!(await confirmReplace('opening the autosaved copy')())) return;
    if (await persistence.recover(id)) enterOpened();
  }

  async function findRecoverable() {
    if ((await persistence.refreshRecoverable()).length === 0)
      useProjectStore.getState().setFlash('This browser holds no autosaved work from other projects.');
  }

  const fileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept=".nexmap,.json,application/json"
      style={{ display: 'none' }}
      data-testid="open-file-input"
      onClick={emptyPicker}
      onChange={async (e) => {
        const file = e.target.files?.[0];
        if (file) await openFromInput(file);
      }}
    />
  );

  const unsavedDialog = unsavedAsk && (
    <UnsavedChangesDialog
      projectName={useProjectStore.getState().projectName}
      action={unsavedAsk.action}
      onChoose={(choice) => {
        setUnsavedAsk(null);
        unsavedAsk.resolve(choice);
      }}
    />
  );

  const readOnly = persistence.readOnly;

  // View-only second tab (#24): editing shortcuts stop here, before the canvas
  // or app stages see them. Save a copy (⌘S), open or start another project, export,
  // the command menu, help and Esc still work; Tab and other plain keys keep their
  // native behavior.
  useEffect(() => {
    if (!readOnly) return;
    return keyboardRouter.registerOverlay((e) => {
      if (e.key === 'Escape' || e.key === '?') return false;
      if (e.altKey && (e.code === 'KeyH' || e.code === 'KeyN')) return false;
      if (e.metaKey || e.ctrlKey) {
        const k = e.key.toLowerCase();
        if (k === 's' || k === 'o' || k === 'e' || k === 'k') return false;
        e.preventDefault();
      }
      return true;
    });
  }, [readOnly]);

  const actions = (
    <>
      <button
        className={shell.topbarBtn}
        onClick={handleNew}
        title="New project (Alt+N)"
      >
        <NexIcon name="new-file" />
        <span>New</span>
      </button>
      <button
        className={shell.topbarBtn}
        onClick={() => void handleOpen()}
        title="Open .nexmap (Ctrl+O)"
      >
        <NexIcon name="open-file" />
        <span>Open</span>
      </button>
      <button
        className={shell.topbarBtn}
        onClick={() => persistence.save()}
        title="Save (Ctrl+S)"
      >
        <NexIcon name="save" />
        <span>Save</span>
      </button>
      {mode === 'network' && (
        <>
          <button
            className={shell.topbarBtn}
            onClick={() => setNexText(true)}
            disabled={readOnly}
            title="NexText — text to diagram"
          >
            <NexIcon name="text" />
            <span>NexText</span>
          </button>
          <button
            className={shell.topbarBtn}
            onClick={() => setImporting({})}
            disabled={readOnly}
            title="Import a file or command output"
          >
            <NexIcon name="import" />
            <span>Import</span>
          </button>
          <button
            className={shell.topbarBtn}
            onClick={() => setExporting(true)}
            title="Export (Ctrl+E)"
          >
            <NexIcon name="export" />
            <span>Export</span>
          </button>
          <ViewSwitcher />
        </>
      )}
      <button
        className={shell.topbarBtn}
        onClick={doUndo}
        disabled={!canUndo || readOnly}
        title="Undo (Ctrl+Z)"
        aria-label="Undo"
      >
        <NexIcon name="undo" />
      </button>
      <button
        className={shell.topbarBtn}
        onClick={doRedo}
        disabled={!canRedo || readOnly}
        title="Redo"
        aria-label="Redo"
      >
        <NexIcon name="redo" />
      </button>
      <button
        className={shell.topbarBtn}
        onClick={switchDesigner}
        title={addsSide ? `${switchLabel} to this project` : switchLabel}
        aria-label={addsSide ? `Switch designer: ${switchLabel}` : 'Switch designer'}
      >
        <NexIcon name={addsSide ? 'plus' : mode === 'rack' ? 'rack' : 'connect'} />
        <span>{addsSide ? switchLabel : mode === 'rack' ? 'Rack designer' : 'Network designer'}</span>
      </button>
      <button
        className={shell.topbarBtn}
        onClick={() => setFx(!effects)}
        aria-pressed={effects}
        aria-label="Sounds and effects"
        title={effects ? 'Turn sounds and effects off' : 'Turn sounds and effects on'}
      >
        <NexIcon name={effects ? 'effects-on' : 'effects-off'} />
      </button>
      <button
        className={shell.topbarBtn}
        onClick={() => setShowPalette(true)}
        title={`Command menu (${keys('⌘K')})`}
        aria-label="Open command menu"
      >
        <NexIcon name="search" />
        <span>Command</span>
      </button>
      <MoreMenu>
        {(close) => (
          <>
            {mode === 'network' && (
              <>
                <button
                  className={shell.menuItem}
                  onClick={() => { setShowPages((p) => !p); close(); }}
                  aria-pressed={showPages}
                >
                  <NexIcon name="pages" />
                  <span>{showPages ? 'Hide pages' : 'Show pages'}</span>
                </button>
                <button className={shell.menuItem} onClick={() => { setPresentation(true); close(); }}>
                  <NexIcon name="presentation" />
                  <span>Presentation</span>
                </button>
                {import.meta.env.DEV && (
                  <button
                    className={shell.menuItem}
                    onClick={() => { setView((v) => (v === 'editor' ? 'perf' : 'editor')); close(); }}
                  >
                    <NexIcon name="inspector" />
                    <span>{view === 'editor' ? 'Performance harness' : 'Editor'}</span>
                  </button>
                )}
                <button className={shell.menuItem} onClick={() => { setShowOutline(true); close(); }}>
                  <NexIcon name="library" />
                  <span>Topology outline</span>
                </button>
                <button className={shell.menuItem} onClick={() => { setSubnetCalc({}); close(); }}>
                  <NexIcon name="plus" />
                  <span>Subnet calculator</span>
                </button>
              </>
            )}
            <button className={shell.menuItem} onClick={() => { setShowCompare(true); close(); }}>
              <NexIcon name="pages" />
              <span>Compare versions</span>
            </button>
            {/* Configurations are written from the network diagram. */}
            {(mode === 'network' || sides.network) && (
              <button className={shell.menuItem} onClick={() => { setConfigs({}); close(); }}>
                <NexIcon name="inspector" />
                <span>Device configs</span>
              </button>
            )}
            <button className={shell.menuItem} onClick={() => { setShowLogo(true); close(); }}>
              <NexIcon name="logo" />
              <span>Project logo…</span>
            </button>
            <button className={shell.menuItem} onClick={() => { setSafeCopy(true); close(); }}>
              <NexIcon name="share-safe" />
              <span>Share a safe copy…</span>
            </button>
            {canProtect() && (
              <button className={shell.menuItem} disabled={readOnly} onClick={() => { void changeProtection(true); close(); }}>
                <NexIcon name="lock" />
                <span>{persistence.isProtected ? 'Change password…' : 'Protect with password…'}</span>
              </button>
            )}
            {persistence.isProtected && (
              <button className={shell.menuItem} disabled={readOnly} onClick={() => { void changeProtection(false); close(); }}>
                <NexIcon name="lock" />
                <span>Remove password</span>
              </button>
            )}
            <button className={shell.menuItem} onClick={() => { setShowHistory(true); close(); }}>
              <NexIcon name="history" />
              <span>Version history</span>
            </button>
            <button className={shell.menuItem} onClick={() => { void findRecoverable(); close(); }}>
              <NexIcon name="open-file" />
              <span>Autosaved projects…</span>
            </button>
            <button className={shell.menuItem} onClick={() => { switchDesigner(); close(); }}>
              <NexIcon name={mode === 'rack' ? 'connect' : 'rack'} />
              <span>{switchLabel}</span>
            </button>
            <button className={shell.menuItem} onClick={() => { toggleTheme(); close(); }}>
              <NexIcon name="theme" />
              <span>{theme === 'light' ? 'Dark theme' : 'Light theme'}</span>
            </button>
            <button className={shell.menuItem} onClick={() => { setShowSettings(true); close(); }}>
              <NexIcon name="settings" />
              <span>Settings</span>
            </button>
            <button className={shell.menuItem} onClick={() => { setShowHelp(true); close(); }}>
              <NexIcon name="help" />
              <span>Keyboard shortcuts</span>
            </button>
            <button className={shell.menuItem} onClick={() => { void takeTour(mode === 'rack' ? 'racks' : 'diagram'); close(); }}>
              <NexIcon name="presentation" />
              <span>Take the tour</span>
            </button>
            <button className={shell.menuItem} onClick={() => { setNews({ before: null }); close(); }}>
              <NexIcon name="history" />
              <span>What’s new</span>
            </button>
            <button className={shell.menuItem} onClick={() => { setShowAbout(true); close(); }}>
              <NexIcon name="help" />
              <span>About &amp; privacy</span>
            </button>
          </>
        )}
      </MoreMenu>
    </>
  );

  // App-shortcut stage of the shared keyboard router (one window listener
  // app-wide). Text fields never reach this — Cmd+Z while typing is native
  // text undo, not model undo — and Cmd+Z mid-drag is consumed by the
  // router's gesture-cancel stage before it can pop history.
  useQuietChrome(); // M3c: earned-quiet chrome demotion driver
  const presentingRef = useRef(presentation);
  presentingRef.current = presentation;
  // The registered handler outlives renders; reach the current handleNew (it
  // reads the designer) rather than a stale capture.
  const handleNewRef = useRef(handleNew);
  handleNewRef.current = handleNew;
  useEffect(() => {
    keyboardRouter.install();
    const unregister = keyboardRouter.registerApp((e) => {
      // Presenting is read-only (#35): no undo/redo or open, and no editor-only
      // overlays (export, palette, help) opening unseen behind it. Swallowed so the
      // browser's own ⌘O / ⌘K don't fire either. Save still works.
      if (presentingRef.current) {
        const k = e.key.toLowerCase();
        if ((e.metaKey || e.ctrlKey) && ['z', 'o', 'e', 'k', ','].includes(k)) {
          e.preventDefault();
          return true;
        }
        if (e.key === '?' || (e.altKey && ['KeyN', 'KeyH'].includes(e.code))) return true;
      }
      // New project: Alt/Option+N (#56). ⌘N/Ctrl+N is the browser's New Window and
      // can't be intercepted, so it isn't offered. Matched by code: Option+N on
      // macOS is a dead key (e.key is 'Dead'/'˜'), not 'n'.
      if (e.altKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyN') {
        e.preventDefault();
        handleNewRef.current();
        return true;
      }
      // Version history, by code for the same reason. Not on the launch screen.
      if (e.altKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyH' && mode) {
        e.preventDefault();
        setShowHistory(true);
        return true;
      }
      if (e.metaKey || e.ctrlKey) {
        const k = e.key.toLowerCase();
        if (k === 'z') {
          e.preventDefault();
          if (e.shiftKey) doRedo();
          else doUndo();
          return true;
        }
        if (k === 's') {
          e.preventDefault();
          void persistence.save();
          return true;
        }
        if (k === 'o') {
          e.preventDefault();
          void handleOpen();
          return true;
        }
        if (k === 'e') {
          e.preventDefault();
          if (mode === 'rack') runRackAction('export');
          else if (mode) setExporting(true);
          return true;
        }
        if (k === ',') {
          e.preventDefault();
          setShowSettings(true);
          return true;
        }
        // The launch screen has a list of its own on this key.
        if (k === 'k' && mode) {
          e.preventDefault();
          setShowPalette((p) => !p);
          return true;
        }
        return false;
      }
      if (e.key === '?' && mode) {
        e.preventDefault();
        setShowHelp(true);
        return true;
      }
      return false;
    });
    const onHelpEvent = () => { if (mode) setShowHelp(true); };
    window.addEventListener('nexmap:help', onHelpEvent);
    return () => {
      unregister();
      window.removeEventListener('nexmap:help', onHelpEvent);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persistence]);

  // Esc exits presentation mode — an OVERLAY, the innermost Escape layer.
  useEffect(() => {
    if (!presentation) return;
    return keyboardRouter.registerOverlay((e) => {
      if (e.key === 'Escape') {
        setPresentation(false);
        return true;
      }
      return false;
    });
  }, [presentation]);

  if (view === 'perf') {
    return (
      <AppShell
        actions={actions}
        projectName="M0 SVG perf harness"
        canvas={
          <Suspense fallback={<DesignerLoading />}>
            <PerfHarness />
          </Suspense>
        }
        status={<span>M0 benchmark — drives the M2 renderer decision</span>}
      />
    );
  }

  if (presentation) {
    return (
      <div style={{ position: 'fixed', inset: 0, background: 'var(--canvas-bg)' }}>
        <ErrorBoundary
          label="presentation"
          extraActions={
            <button type="button" className={shell.topbarBtn} onClick={() => setPresentation(false)}>
              Exit presentation
            </button>
          }
        >
          <Suspense fallback={<DesignerLoading />}>
            <Canvas readOnly showPages={showPages} />
          </Suspense>
        </ErrorBoundary>
        <LogoCorner />
        <button
          className={shell.topbarBtn}
          onClick={() => setPresentation(false)}
          style={{
            position: 'fixed',
            top: 12,
            right: 12,
            zIndex: 50,
            background: 'var(--chrome-bg)',
          }}
        >
          <NexIcon name="close" />
          <span>Exit presentation (Esc)</span>
        </button>
      </div>
    );
  }

  const showFirstRun = shouldShowFirstRun({
    done: firstRunDone,
    docRevision,
    recoverable,
    mode,
  });

  // Entry chooser: ask which designer whenever none is active. This must NOT
  // also require `recoverable === null` — a lingering autosave draft used to
  // bypass the chooser and fall through to `isRack = false`, silently
  // rendering the Network Designer. So picking Rack after a switch-designer
  // with a draft present landed you in Network. The chooser owns the
  // mode===null state; the recovery prompt appears inside whichever designer
  // is then chosen.
  if (mode === null) {
    prefetchEditor();
    return (
      <>
        <DesignerChooser
          onPick={pickMode}
          onOpen={() => void handleOpen()}
          onStart={(start) => void startProject(start)}
          onBoth={() => {
            pickMode('network');
            setNewAsk('both');
          }}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
        {/* The fallback input and an Open failure live on the launch screen too (#23). */}
        {fileInput}
        {(persistence.error || flash) && (
          <div style={{ position: 'fixed', inset: 0, zIndex: 100, pointerEvents: 'none' }}>
            {persistence.error && <ErrorToast message={persistence.error} />}
            {flash && (
              <NoticeToast message={flash} onDismiss={() => useProjectStore.getState().setFlash(null)} />
            )}
          </div>
        )}
        {showSettings && (
          <Suspense fallback={null}>
            <SettingsDialog onClose={() => setShowSettings(false)} />
          </Suspense>
        )}
        {unsavedDialog}
        {newsDialog}
        <PasswordPrompt />
      </>
    );
  }
  const isRack = mode === 'rack';

  return (
    <AppShell
      actions={actions}
      titleNode={<EditableTitle />}
      fullBleed={isRack}
      left={
        isRack ? undefined : (
          <ReadOnlyGate on={readOnly}>
            <Suspense fallback={null}>
              <LeftPanel />
            </Suspense>
          </ReadOnlyGate>
        )
      }
      right={
        isRack ? undefined : (
          <ReadOnlyGate on={readOnly}>
            <Suspense fallback={null}>
              <Inspector />
            </Suspense>
          </ReadOnlyGate>
        )
      }
      canvas={
        <>
          {readOnly && <ReadOnlyBanner />}
          <Suspense fallback={<DesignerLoading />}>
            {isRack ? (
              <ReadOnlyGate on={readOnly}>
                <RackDesigner />
              </ReadOnlyGate>
            ) : (
              <>
                <Canvas showPages={showPages} readOnly={readOnly} />
                {siteLevel && (
                  <Suspense fallback={null}>
                    <SitesOverview readOnly={readOnly} />
                  </Suspense>
                )}
              </>
            )}
          </Suspense>
          {(newAsk || showFirstRun) && !recoverable && !telling && (
            <FirstRun
              key={newAsk ?? 'first'}
              initial={newAsk ?? 'network'}
              replacing={newAsk !== null && !showFirstRun}
              onStart={(start) => void startProject(start)}
              onClose={() => {
                setNewAsk(null);
                if (showFirstRun) setFirstRunDone(true);
              }}
              onOpenFile={(file) => void openFromInput(file)}
            />
          )}
          {recoverable && !telling && (
            <RecoveryDialog
              drafts={persistence.recoverable}
              leaveLabel={untouched ? 'Start fresh' : 'Not now'}
              onRecover={(id) => void recoverDraft(id)}
              onDiscard={(id) => void persistence.discardDraft(id)}
              onLeave={persistence.leaveRecoverable}
            />
          )}
          {persistence.error && <ErrorToast message={persistence.error} />}
          {persistence.notice && !flash && (
            <NoticeToast message={persistence.notice} onDismiss={persistence.dismissNotice} />
          )}
          {flash && (
            <NoticeToast message={flash} onDismiss={() => useProjectStore.getState().setFlash(null)} />
          )}
          {newsDialog}
          <PasswordPrompt />
          <Suspense fallback={null}>
            {siteDialog === 'tidy-sites' && <TidySitesDialog onClose={() => setSiteDialog(null)} />}
            {join && <JoinRequest {...join} onClose={() => setJoin(null)} />}
            {portsOf && <PortEditor {...portsOf} onClose={() => setPortsOf(null)} />}
            {siteDialog === 'rack-gear' && <RackGearDialog onClose={() => setSiteDialog(null)} />}
            {showLogo && <LogoDialog onClose={() => setShowLogo(false)} />}
            {safeCopy && <SafeCopyDialog onClose={() => setSafeCopy(false)} />}
            {nexText && <NexTextDialog onClose={() => setNexText(false)} />}
            {importing && (
              <ImportDialog initialText={importing.text} onClose={() => setImporting(null)} />
            )}
            {exporting && <ExportDialog onClose={() => setExporting(false)} />}
            {showHelp && <ShortcutsDialog designer={mode} onClose={() => setShowHelp(false)} />}
            {showAbout && <AboutDialog onClose={() => setShowAbout(false)} />}
            {showOutline && <OutlineDialog onClose={() => setShowOutline(false)} />}
            {subnetCalc && (
              <SubnetCalcDialog initialCidr={subnetCalc.cidr} onClose={() => setSubnetCalc(null)} />
            )}
            {showCompare && <CompareDialog onClose={() => setShowCompare(false)} />}
            {labels && <LabelDialog rackId={labels.rackId} areaId={labels.areaId} onClose={() => setLabels(null)} />}
            {configs && <DeviceConfigsDialog deviceId={configs.deviceId} onClose={() => setConfigs(null)} />}
            {showHistory && (
              <HistoryDialog
                designer={mode}
                fileName={persistence.fileName}
                onClose={() => setShowHistory(false)}
              />
            )}
            {showSettings && (
              <SettingsDialog onClose={() => setShowSettings(false)} />
            )}
          </Suspense>
          <ValidationAnnouncer issues={!isRack} />
          {showPalette &&
            (() => {
              const st = useProjectStore.getState;
              // Commands relevant in both designers.
              const generic: PaletteCommand[] = [
                { id: 'new', label: 'New project…', hint: keys('⌥N'), group: 'File', run: handleNew },
                { id: 'open', label: 'Open .nexmap…', hint: keys('⌘O'), group: 'File', run: () => void handleOpen() },
                { id: 'save', label: 'Save', hint: keys('⌘S'), group: 'File', run: () => void persistence.save() },
                {
                  id: 'logo',
                  label: 'Project logo…',
                  hint: 'on exports and beside the name (brand, organisation, company)',
                  group: 'File',
                  run: () => setShowLogo(true),
                },
                {
                  id: 'safe-copy',
                  label: 'Share a safe copy…',
                  hint: 'hides names, addresses and serials (anonymise, redact)',
                  group: 'File',
                  run: () => setSafeCopy(true),
                },
                ...(canProtect()
                  ? [
                      {
                        id: 'protect',
                        label: persistence.isProtected ? 'Change the project password…' : 'Protect with a password…',
                        hint: 'encrypts the saved file',
                        group: 'File',
                        run: () => void changeProtection(true),
                      },
                    ]
                  : []),
                { id: 'history', label: 'Version history…', hint: keys('⌥H'), group: 'File', run: () => setShowHistory(true) },
                {
                  id: 'recover',
                  label: 'Autosaved projects…',
                  hint: 'work this browser kept, to recover or discard',
                  group: 'File',
                  run: () => void findRecoverable(),
                },
                { id: 'undo', label: 'Undo', hint: keys('⌘Z'), group: 'Edit', run: doUndo },
                { id: 'redo', label: 'Redo', hint: keys('⌘⇧Z'), group: 'Edit', run: doRedo },
                {
                  id: 'switch',
                  label: switchLabel,
                  hint: 'same project',
                  group: 'View',
                  run: switchDesigner,
                },
                { id: 'theme', label: 'Toggle theme', group: 'View', run: toggleTheme },
                { id: 'settings', label: 'Settings', hint: keys('⌘,'), group: 'View', run: () => setShowSettings(true) },
                { id: 'effects', label: effects ? 'Turn sounds and effects off' : 'Turn sounds and effects on', group: 'View', run: () => setFx(!effects) },
                { id: 'shortcuts', label: 'Keyboard shortcuts', hint: '?', group: 'View', run: () => setShowHelp(true) },
                { id: 'tour', label: 'Take the tour', hint: mode === 'rack' ? 'the racks, step by step (help, tutorial)' : 'the diagram, step by step (help, tutorial)', group: 'View', run: () => void takeTour(mode === 'rack' ? 'racks' : 'diagram') },
                { id: 'tour-cables', label: 'Tour of ports, parts and cables', hint: 'what came with 0.13, on a sample', group: 'View', run: () => void takeTour('cables') },
                { id: 'whats-new', label: 'What’s new', hint: 'changes in this version and before', group: 'View', run: () => setNews({ before: null }) },
                { id: 'about', label: 'About & privacy', group: 'View', run: () => setShowAbout(true) },
                {
                  id: 'labels',
                  label: 'Print labels…',
                  hint: 'cables, devices and patch panels',
                  group: 'File',
                  run: () => setLabels({}),
                },
                ...(mode === 'network' || sides.network
                  ? [
                      {
                        id: 'configs',
                        label: 'Device configs (Cisco, Arista, Junos, Aruba, MikroTik, netplan)…',
                        hint: 'starter configurations from the diagram',
                        group: 'File',
                        run: () => setConfigs({}),
                      },
                    ]
                  : []),
                {
                  id: 'compare',
                  label: 'Compare with another version…',
                  hint: 'what changed since an older save',
                  group: 'File',
                  run: () => setShowCompare(true),
                },
              ];
              // Conductor (slice 1): summon a device by name. Type its name in the
              // palette and it appears, selected, with the view jumped to it — the
              // declarative "type to create" flow, unified with the one Cmd+K surface
              // (no second type-driven modal, per the design review).
              const picked = [...st().selection].flatMap((id) => st().getDevice(id) ?? []);
              const beside = picked.length === 1 ? picked[0]!.name || 'the selected device' : null;
              const deviceSummon: PaletteCommand[] = QUICK_CREATE_TYPES.map((t) => ({
                id: `add-${t}`,
                label: `Add ${defaultDeviceName(t)}`,
                hint: beside ? `connected to ${beside}` : 'device',
                group: 'Build',
                // Lands where you're looking, or beside the one selected device and
                // connected to it — the store owns placement + wiring (one undo).
                run: () => st().summonDevice(t),
              }));
              // Conductor: scaffold a whole topology into the current diagram, at the
              // viewport, reusing the curated starter registry (blank is just "new").
              const templateInserts: PaletteCommand[] = TEMPLATES.filter(
                (tpl) => tpl.key !== 'blank' && !tpl.guided,
              ).map((tpl) => ({
                id: `template-${tpl.key}`,
                label: `Insert: ${tpl.name}`,
                hint: 'template',
                group: 'Build',
                run: () => st().insertTemplate(tpl.key),
              }));
              // Topology-only commands — hidden in the Rack designer.
              const selCount = st().selection.size;
              // Conductor, proactive: how many changes each safe fixer would make on
              // the current design. A fix that would do something jumps to a
              // "Suggested" group at the top of the palette with its live count; the
              // rest sit quietly under "Repair". Snapshot at open, like selCount.
              const fixCounts = st().conductorFixCounts();
              const n = (id: string) => fixCounts[id] ?? 0;
              const fixGroup = (id: string) => (n(id) > 0 ? 'Suggested' : 'Repair');
              const totalFixable = Object.values(fixCounts).reduce((a, b) => a + b, 0);
              // Declarative invariants by intent: declare/retract each built-in rule
              // from ⌘K (hint = its live status), and — when declared rules are broken
              // and have a remedy — a Suggested "Restore" that brings the design back
              // into compliance without opening the Rules panel.
              const invariants = st().invariantsAll();
              const invEnabled = st().invariantsEnabled;
              const invViolations = st().invariantViolations;
              const restorableIds = new Set([
                ...invariants.filter((i) => i.restorable).map((i) => i.id),
                ...st().customRules.filter(isCustomRuleRestorable).map((r) => r.id),
              ]);
              const brokenRestorable = invViolations.filter((v) => restorableIds.has(v.id)).length;
              const ruleCommands: PaletteCommand[] = invariants.map((inv) => {
                const on = invEnabled.has(inv.id);
                const v = invViolations.find((x) => x.id === inv.id);
                return {
                  id: `rule-${inv.id}`,
                  label: `${on ? 'Retract' : 'Declare'} rule: ${inv.label}`,
                  hint: !on ? 'not declared' : v ? violationTodo(v) : 'met',
                  group: 'Rules',
                  run: () => st().toggleInvariant(inv.id),
                };
              });
              // Authored rules too: retract one by name (re-declare by typing it again).
              for (const r of st().customRules) {
                const v = invViolations.find((x) => x.id === r.id);
                ruleCommands.push({
                  id: `rule-custom-${r.id}`,
                  label: `Retract rule: ${customRuleLabel(r)}`,
                  hint: v ? violationTodo(v) : 'met',
                  group: 'Rules',
                  run: () => st().removeCustomRule(r.id),
                });
              }
              // What the design already does, offered as rules to lock in.
              for (const sg of suggestRules(
                st().ruleContext(),
                { invariants: invEnabled, customRules: st().customRules },
              )) {
                ruleCommands.push({
                  id: `rule-suggest-${sg.key}`,
                  label: `Lock in rule: ${sg.label}`,
                  hint: 'true now',
                  group: 'Rules',
                  run: () =>
                    sg.builtInId
                      ? st().toggleInvariant(sg.builtInId)
                      : st().addCustomRule(sg.rule!.kind, sg.rule!.fromRole, sg.rule!.target, sg.rule!.min),
                });
              }
              // Quick fixes for broken connectivity / isolation rules, by name — and all
              // of them at once when there's more than one.
              const fixes = ruleFixes(
                st().ruleContext(),
                { invariants: invEnabled, customRules: st().customRules },
                { max: 20 },
              );
              if (fixes.length > 1) {
                ruleCommands.push({
                  id: 'rule-fix-all',
                  label: `Apply all ${fixes.length} rule fixes`,
                  hint: 'one undo step',
                  group: 'Rules',
                  run: () => st().applyAllRuleFixes(),
                });
              }
              for (const f of fixes) {
                ruleCommands.push({
                  id: `rule-fix-${f.key}`,
                  label:
                    f.kind === 'connect'
                      ? `Connect ${f.deviceName} to ${f.targetName}`
                      : `Cut ${f.linkLabel}`,
                  hint: `fixes ${f.ruleLabel}`,
                  group: 'Rules',
                  run: () => st().applyRuleFix(f),
                });
              }
              // Carry rules between designs.
              if (invEnabled.size + st().customRules.length > 0) {
                ruleCommands.push({
                  id: 'rules-save',
                  label: 'Save rules as file…',
                  hint: '.nexrules',
                  group: 'Rules',
                  run: saveRulesFile,
                });
              }
              ruleCommands.push({
                id: 'rules-load',
                label: 'Load rules from a file…',
                hint: '.nexrules or .nexmap',
                group: 'Rules',
                run: loadRulesFile,
              });
              if (brokenRestorable > 0) {
                ruleCommands.unshift({
                  id: 'restore-rules',
                  label: `Restore ${brokenRestorable} declared rule${brokenRestorable === 1 ? '' : 's'}`,
                  hint: 'runs each broken rule’s remedy in order',
                  group: 'Suggested',
                  run: () => st().restoreAllInvariants(),
                });
              }
              // Every site by name, to jump to one.
              const siteAt = st().openedSite?.level ?? usefulLevel({ devices: st().devicesAll(), racks: st().racksAll(), locations: st().locationsAll() });
              const siteCommands: PaletteCommand[] = [
                { id: 'sites', label: 'Sites overview', hint: 'one card for each site', group: 'View', run: () => st().showSites(siteAt) },
                ...(st().openedSite ? [{ id: 'site-all', label: 'Show the whole design', group: 'View', run: () => st().closeSite() }] : []),
                ...sitesOf({ devices: st().devicesAll(), racks: st().racksAll(), locations: st().locationsAll() }, siteAt)
                  .sites.filter((s) => s.key !== NO_SITE && s.devices.length > 0)
                  .map((s) => ({
                    id: `site-${s.key}`,
                    label: `Go to ${s.name}`,
                    hint: `${s.devices.length} device${s.devices.length === 1 ? '' : 's'}`,
                    group: 'Sites',
                    run: () => void st().openSite(siteAt, s.key),
                  })),
              ];
              const networkOnly: PaletteCommand[] = [
                ...deviceSummon,
                ...templateInserts,
                {
                  id: 'weave',
                  label: 'Weave selection into a fabric (auto-connect)',
                  hint: selCount >= 2 ? `${selCount} selected` : 'select 2+',
                  disabled: selCount < 2,
                  group: 'Connect',
                  run: () => st().weaveFabric(),
                },
                {
                  id: 'hub',
                  label: 'Wire selection to its hub (star)',
                  hint: selCount >= 2 ? `${selCount} selected` : 'select spokes + 1 switch/router',
                  disabled: selCount < 2,
                  group: 'Connect',
                  run: () => st().wireToHub(),
                },
                {
                  id: 'auto-ip',
                  label: 'Auto-assign IP addresses',
                  hint: 'IPAM',
                  group: 'Address',
                  run: () => st().autoAddressDevices(),
                },
                {
                  id: 'segment',
                  label: 'Segment selection into a subnet',
                  hint: selCount >= 1 ? `${selCount} selected` : 'select devices',
                  disabled: selCount < 1,
                  group: 'Address',
                  run: () => st().segmentSelection(),
                },
                {
                  id: 'uplink',
                  label: 'Connect to the internet (uplink)',
                  hint: 'wires your firewall/router to an ISP',
                  group: 'Connect',
                  run: () => st().connectToInternet(),
                },
                {
                  id: 'redundant',
                  label: 'Add a redundant twin (fix a single point of failure)',
                  hint: selCount === 1 ? 'clones the selected device' : 'select one device',
                  disabled: selCount !== 1,
                  group: 'Resilience',
                  run: () => st().addRedundantTwin(),
                },
                {
                  id: 'scan-spof',
                  label: 'Scan for single points of failure',
                  hint: 'selects every weak device',
                  group: 'Resilience',
                  run: () => st().scanWeakPoints(),
                },
                {
                  id: 'harden',
                  label: 'Harden the design (twin every single point of failure)',
                  hint: 'adds a redundant twin to each weak device',
                  group: 'Resilience',
                  run: () => st().hardenDesign(),
                },
                {
                  id: 'assign-gateways',
                  label: n('assign-gateways') > 0
                    ? `Assign gateways to ${n('assign-gateways')} subnet${n('assign-gateways') === 1 ? '' : 's'}`
                    : 'Assign gateways to subnets',
                  hint: 'adopts an in-range router/firewall per subnet',
                  group: fixGroup('assign-gateways'),
                  run: () => st().assignGateways(),
                },
                {
                  id: 'dedupe-ips',
                  label: n('dedupe-ips') > 0
                    ? `Resolve ${n('dedupe-ips')} duplicate IP address${n('dedupe-ips') === 1 ? '' : 'es'}`
                    : 'Resolve duplicate IP addresses',
                  hint: 're-addresses devices that share an address',
                  group: fixGroup('dedupe-ips'),
                  run: () => st().deduplicateIps(),
                },
                {
                  id: 'cover-orphans',
                  label: n('cover-orphans') > 0
                    ? `Draw ${n('cover-orphans')} subnet${n('cover-orphans') === 1 ? '' : 's'} to cover orphan addresses`
                    : 'Draw subnets to cover orphan addresses',
                  hint: 'adds a /24 for IPs outside every subnet',
                  group: fixGroup('cover-orphans'),
                  run: () => st().coverOrphanIps(),
                },
                {
                  id: 'addr-ifaces',
                  label: 'Auto-address interfaces',
                  hint: 'gives each port an IP from its device’s subnet',
                  group: 'Address',
                  run: () => st().autoAddressInterfaces(),
                },
                {
                  id: 'dedupe-names',
                  label: n('dedupe-names') > 0
                    ? `Resolve ${n('dedupe-names')} duplicate device name${n('dedupe-names') === 1 ? '' : 's'}`
                    : 'Resolve duplicate device names',
                  hint: 'renames devices that share a name',
                  group: fixGroup('dedupe-names'),
                  run: () => st().deduplicateNames(),
                },
                {
                  id: 'dedupe-vlans',
                  label: n('dedupe-vlans') > 0
                    ? `Resolve ${n('dedupe-vlans')} duplicate VLAN ID${n('dedupe-vlans') === 1 ? '' : 's'}`
                    : 'Resolve duplicate VLAN IDs',
                  hint: 'renumbers VLANs that share an 802.1Q ID',
                  group: fixGroup('dedupe-vlans'),
                  run: () => st().deduplicateVlans(),
                },
                {
                  id: 'name-unnamed',
                  label: n('name-unnamed') > 0
                    ? `Name ${n('name-unnamed')} unnamed device${n('name-unnamed') === 1 ? '' : 's'}`
                    : 'Name unnamed devices',
                  hint: 'labels blank devices from their type',
                  group: fixGroup('name-unnamed'),
                  run: () => st().nameUnnamedDevices(),
                },
                {
                  id: 'prune-links',
                  label: n('prune-links') > 0
                    ? `Prune ${n('prune-links')} dangling link${n('prune-links') === 1 ? '' : 's'}`
                    : 'Prune dangling links',
                  hint: 'removes links that point at a missing device',
                  group: fixGroup('prune-links'),
                  run: () => st().pruneDanglingLinks(),
                },
                {
                  id: 'clear-ifaces',
                  label: n('clear-ifaces') > 0
                    ? `Clear ${n('clear-ifaces')} dangling interface reference${n('clear-ifaces') === 1 ? '' : 's'}`
                    : 'Clear dangling interface references',
                  hint: 'drops link ports that no longer exist',
                  group: fixGroup('clear-ifaces'),
                  run: () => st().clearDanglingIfaces(),
                },
                {
                  id: 'fix-all',
                  label: totalFixable > 0
                    ? `Fix all ${totalFixable} safe issue${totalFixable === 1 ? '' : 's'}`
                    : 'Fix all safe issues',
                  hint: 'runs every automatic Conductor remedy at once',
                  group: totalFixable > 0 ? 'Suggested' : 'Repair',
                  run: () => st().fixAllSafeIssues(),
                },
                ...ruleCommands,
                { id: 'export', label: 'Export…', hint: keys('⌘E'), group: 'File', run: () => setExporting(true) },
                { id: 'import', label: 'Import…', group: 'File', run: () => setImporting({}) },
                { id: 'nextext', label: 'NexText (describe in text)…', group: 'Build', run: () => setNexText(true) },
                {
                  id: 'rack-gear',
                  label: 'Add rack gear to the diagram',
                  hint: 'connected the way it is cabled',
                  group: 'Build',
                  run: () => void st().addRackGearToDiagram(),
                },
                {
                  id: 'rack-gear-choose',
                  label: 'Choose rack gear for the diagram…',
                  hint: 'the same devices, on both',
                  group: 'Build',
                  run: () => setSiteDialog('rack-gear'),
                },
                {
                  id: 'rack-only',
                  label: st().hideRackOnly ? 'Show gear that is only in the rack' : 'Hide gear that is only in the rack',
                  hint: 'on the diagram; nothing is deleted',
                  group: 'View',
                  run: () => st().setHideRackOnly(!st().hideRackOnly),
                },
                ...siteCommands,
                {
                  id: 'tidy-sites',
                  label: 'Tidy up by site…',
                  hint: 'sites, buildings, floors or rooms together',
                  group: 'View',
                  run: () => setSiteDialog('tidy-sites'),
                },
                {
                  id: 'tidy',
                  label: 'Tidy up',
                  hint: 'align rows, columns and gaps; keeps your layout',
                  group: 'View',
                  run: () => void import('./canvas/tidyUp').then((m) => m.tidyDiagram()),
                },
                {
                  id: 'projection',
                  label: 'Toggle 2D / isometric view',
                  group: 'View',
                  run: () => st().setProjection(st().projection === 'iso' ? 'flat' : 'iso'),
                },
                {
                  id: 'blueprint',
                  label: st().projection === 'blueprint' ? 'Leave blueprint view' : 'Blueprint view',
                  hint: 'the diagram as a drafting sheet',
                  group: 'View',
                  run: () =>
                    st().setProjection(st().projection === 'blueprint' ? 'flat' : 'blueprint'),
                },
                ...colourCommands(),
                {
                  id: 'reroute',
                  label: 'Route selected link(s) around obstacles',
                  group: 'View',
                  run: () => st().rerouteSelectedLinks(),
                },
                { id: 'selectall', label: 'Select all', hint: keys('⌘A'), group: 'Edit', run: () => st().selectAll() },
                { id: 'deselect', label: 'Deselect', group: 'Edit', run: () => st().clearSelection() },
                { id: 'present', label: 'Presentation mode', group: 'View', run: () => setPresentation(true) },
                { id: 'outline', label: 'Topology outline (accessible list)', group: 'View', run: () => setShowOutline(true) },
                {
                  id: 'path-check',
                  label: 'Check a path: can A reach B?',
                  hint: 'hop by hop, with subnet, gateway and VLAN checks',
                  group: 'Resilience',
                  run: () => requestDialog({ dialog: 'path-check' }),
                },
                {
                  id: 'subnet-calc',
                  label: 'Subnet calculator (split, VLSM)…',
                  hint: 'work out ranges and add them to the IP plan',
                  group: 'Address',
                  run: () => setSubnetCalc({}),
                },
              ];
              // A view-only tab (#24) offers only what doesn't edit the project.
              const VIEW_SAFE = new Set(['new', 'open', 'recover', 'save', 'switch', 'theme', 'settings', 'shortcuts', 'about', 'compare', 'labels', 'configs', 'history']);
              const cmds: PaletteCommand[] = readOnly
                ? [...generic.filter((c) => VIEW_SAFE.has(c.id)), ...(mode === 'network' ? siteCommands : [])]
                : mode === 'rack'
                  ? [...rackPaletteCommands(st().racksAll().length > 0), ...generic]
                  : [...generic.slice(0, 7), ...networkOnly, ...generic.slice(7)];
              // Declare a rule by saying it: when the query reads as a custom rule
              // ("every camera lives in CCTV"), offer it first, with a live preview of
              // what it would flag. An identical rule already declared is shown, disabled.
              const ruleIntent = (q: string): PaletteCommand[] => {
                const roles = [
                  ...new Set(st().devicesAll().map((d) => d.role?.trim()).filter((r): r is string => !!r)),
                ];
                const subnetRefs = st()
                  .subnetsAll()
                  .flatMap((sn) => (sn.name?.trim() ? [sn.name.trim(), sn.cidr] : [sn.cidr]));
                const r = parseRuleIntent(q, roles, subnetRefs);
                if (!r) return [];
                const spec: CustomRuleSpec = {
                  id: 'intent-preview',
                  kind: r.kind,
                  fromRole: r.fromRole,
                  toRole: r.kind === 'placement' || r.kind === 'count' || r.kind === 'naming' ? '' : r.target,
                  min: r.min,
                  ...(r.kind === 'placement' ? { subnet: r.target } : {}),
                  ...(r.kind === 'naming' ? { pattern: r.target } : {}),
                };
                const same = (a: string | undefined, b: string | undefined) =>
                  (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
                const exists = st().customRules.some(
                  (x) =>
                    x.kind === spec.kind &&
                    same(x.fromRole, spec.fromRole) &&
                    same(x.toRole, spec.toRole) &&
                    same(x.subnet, spec.subnet) &&
                    (x.pattern ?? '') === (spec.pattern ?? '') &&
                    x.min === spec.min,
                );
                const preview = evaluateCustomRules([spec], st().ruleContext())[0];
                // Same rule, new number ("at least 3 firewalls" over "at least 2"):
                // offer to change the declared one instead of adding a second.
                const restated = !exists && hasMinimum(spec.kind) ? findRestated(st().customRules, spec) : undefined;
                return [
                  {
                    id: 'intent-rule',
                    label: restated
                      ? `Change rule: ${customRuleLabel(spec)} (was ${restated.min})`
                      : `Declare rule: ${customRuleLabel(spec)}`,
                    // "met now" only when the rule actually checks something: a role no
                    // device carries yet is vacuously met, so say so (catches typos too).
                    // A count rule isn't vacuous with none present — it's short.
                    hint: exists
                      ? 'already declared'
                      : r.kind === 'naming'
                        ? countedDevices(r.fromRole, st().devicesAll()).length === 0
                          ? `no “${r.fromRole}” devices yet`
                          : preview
                            ? `${violationTodo(preview)}${namingCanGenerate(r.target) ? ' — Restore can rename' : ''}`
                            : 'met now'
                      : r.kind !== 'count' && !st().devicesAll().some((d) => plays(d, r.fromRole))
                        ? `no “${r.fromRole}” devices yet`
                        : preview
                          ? violationTodo(preview)
                          : 'met now',
                    disabled: exists,
                    run: () => st().addCustomRule(r.kind, r.fromRole, r.target, r.min),
                  },
                ];
              };
              return (
                <CommandPalette
                  commands={cmds}
                  // Rules are about the network: nothing to declare for racks alone.
                  intent={readOnly || (isRack && !sides.network) ? () => [] : ruleIntent}
                  onClose={() => setShowPalette(false)}
                />
              );
            })()}
          {fileInput}
          {unsavedDialog}
          {touring && (
            <Suspense fallback={null}>
              <TourCard key={touring} tour={touring} sample={onSample} onEnd={endTour} />
            </Suspense>
          )}
        </>
      }
      bottom={
        isRack ? undefined : (
          <ReadOnlyGate on={readOnly}>
            <Suspense fallback={null}>
              <BottomPanel />
            </Suspense>
          </ReadOnlyGate>
        )
      }
      status={<StatusBar persistence={persistence} mode={mode} />}
    />
  );
}

function StatusBar({
  persistence,
  mode,
}: {
  persistence: ReturnType<typeof usePersistence>;
  mode: DesignerMode | null;
}) {
  const sample = useProjectStore((s) => s.sample);
  const label =
    persistence.status === 'saving'
      ? 'Saving…'
      : persistence.status === 'readonly'
        ? 'Read-only'
        : persistence.status === 'error'
          ? 'Autosave failed'
          : persistence.lastSavedAt
            ? `Autosaved ${persistence.lastSavedAt}`
            : 'All changes saved locally';
  return (
    <>
      {persistence.isProtected && (
        <span title="The saved file is encrypted with your password">
          <NexIcon name="lock" size={12} /> Protected
        </span>
      )}
      <span>{sample ? 'A sample' : (persistence.fileName ?? 'Not saved to a file yet')}</span>
      <span>{sample ? 'It is not kept' : label}</span>
      <span style={{ marginLeft: 'auto' }} />
      {/* Validation is a network-topology concern; the rack designer has none. */}
      {mode === 'rack' ? <span>Rack designer</span> : <ValidationSummary />}
    </>
  );
}
