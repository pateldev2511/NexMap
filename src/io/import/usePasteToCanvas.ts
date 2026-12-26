import { useEffect } from 'react';
import { useProjectStore } from '@/store/projectStore';
import { DESKTOP_FILE_MESSAGE, isDesktopFileText } from '@/model/origin';
import type { Device } from '@/model/types';
import { isTextTarget } from '@/input/router';
import { exportInventoryCsv } from '../export/csvExport';
import { importPastedCsv, looksLikeCsv } from './clipboardImport';
import { looksLikeDeviceFacts } from './factsSniff';
import { looksLikeShowOutput, parseShowOutput, shortOf } from './showCommands';
import { requestDialog } from '@/ui/appEvents';
import { pasteSource, writeMarkerOnEvent } from './canvasClipboard';
import { isWebKit, pasteCatcher } from './pasteCatcher';
import { readFileAsDataUrl } from '../readFileAsDataUrl';

const IMAGE_MAX_BYTES = 20 * 1024 * 1024;
/** Largest command-output paste handled straight on the canvas (about 2 MB). */
const MAX_PASTED_SHOW_CHARS = 2_000_000;

/**
 * The network canvases that are mounted, newest last, each saying whether it is
 * read-only (presentation). Canvas registers itself (registerPasteCanvas); paste
 * reads the newest at event time and again when an async image import lands.
 */
const canvases: { readOnly: boolean }[] = [];

/** Register a mounted network canvas as the paste target. Returns the unregister. */
export function registerPasteCanvas(target: { readOnly: boolean }): () => void {
  canvases.push(target);
  return () => {
    const i = canvases.lastIndexOf(target);
    if (i >= 0) canvases.splice(i, 1);
  };
}

const activeCanvas = () => canvases[canvases.length - 1] ?? null;
/**
 * No paste of any kind on a read-only canvas (presentation, #35) or in a view-only
 * tab, where another tab is the writer (#24).
 */
const pasteLocked = () =>
  (activeCanvas()?.readOnly ?? false) || useProjectStore.getState().readOnly;

/** Does any pasted device share a (short) name or management address with the design? */
function mentionsExisting(pasted: Device[], existing: Device[]): boolean {
  const names = new Set(existing.map((d) => shortOf(d.name.trim().toLowerCase())));
  const ips = new Set(existing.flatMap((d) => d.managementIp?.split('/')[0]?.trim() || []));
  return pasted.some(
    (d) =>
      names.has(shortOf(d.name.trim().toLowerCase())) ||
      (!!d.managementIp && ips.has(d.managementIp)),
  );
}

/**
 * Paste-to-canvas (Stage 2). The ONE place keyboard paste is decided (#52) — the
 * canvas's ⌘V keydown no longer preventDefaults, so the browser's paste event
 * always arrives here carrying the system clipboard:
 *  - the canvas's own copy marker → internal device paste (store.paste)
 *  - clipboard image              → raster background underlay (size-clamped by store.addImage)
 *  - switch/router CLI output     → new devices + links, or a review in the Import dialog
 *                                   when it describes devices the design already has
 *  - clipboard CSV                → devices/links/subnets/vlans via the shared CSV model
 *  - nothing importable           → the internal clipboard, if there is one
 * (see canvasClipboard for why the marker tells "copied here" from "copied elsewhere since").
 *
 * Normal paste inside form fields is left alone, and a read-only canvas ignores
 * paste entirely — including an image import still decoding when presenting began.
 * All applies are single, undoable transactions.
 */
export function usePasteToCanvas(): void {
  useEffect(() => {
    function pasteInternal(e: ClipboardEvent) {
      e.preventDefault();
      const store = useProjectStore.getState();
      store.paste();
      store.runValidation();
    }

    function onPaste(e: ClipboardEvent) {
      const caught = catcher?.caught(e) ?? false;
      if (caught) e.preventDefault();
      else if (isTextTarget(e.target)) return; // let the field handle its own paste
      if (pasteLocked()) return; // presenting, or a view-only tab
      const store = useProjectStore.getState();
      // The internal clipboard pastes onto a mounted network canvas only.
      const internal = !!activeCanvas() && store.hasClipboard();
      const src = pasteSource(e.clipboardData, internal);
      if (src.kind === 'none') return;
      if (src.kind === 'internal') {
        pasteInternal(e);
        return;
      }

      // 1) Image → underlay.
      if (src.kind === 'image') {
        const file = src.file;
        if (file && file.size > 0 && file.size <= IMAGE_MAX_BYTES) {
          e.preventDefault();
          readFileAsDataUrl(file).then(
            (href) => {
              const img = new Image();
              // Decoding is async: re-check, presentation may have begun meanwhile.
              const add = (w: number, h: number) => {
                if (!pasteLocked()) useProjectStore.getState().addImage(href, w, h);
              };
              img.onload = () => add(img.naturalWidth || 400, img.naturalHeight || 300);
              img.onerror = () => add(400, 300);
              img.src = href;
            },
            () => useProjectStore.getState().setFlash('Could not read the pasted image.'),
          );
        }
        return;
      }

      if (isDesktopFileText(src.text)) {
        e.preventDefault();
        store.setFlash(DESKTOP_FILE_MESSAGE);
        return;
      }

      // 1b) Switch/router CLI output (CDP/LLDP neighbours, ARP) → devices + links,
      // before the CSV check: LLDP/CDP lines contain commas and must not become rows.
      // Parsing runs on the paste event itself, so keep it to what a person would
      // paste; anything larger goes through Import, which shows a preview first.
      const oversized = src.text.length > MAX_PASTED_SHOW_CHARS;
      const sample = oversized ? src.text.slice(0, 64_000) : src.text;
      const facts = looksLikeDeviceFacts(sample);
      if (facts || looksLikeShowOutput(sample)) {
        e.preventDefault();
        if (oversized) {
          store.setFlash('That command output is too large to paste here. Use Import → Paste command output instead.');
          return;
        }
        try {
          const res = facts ? null : parseShowOutput(src.text, store.defaultLayerId());
          // It describes devices this design may already have: review what would change
          // in the Import dialog instead of dropping a second copy on the canvas.
          if (!res || mentionsExisting(res.devices, store.devicesAll())) {
            requestDialog({ dialog: 'import', text: src.text });
            return;
          }
          if (res.devices.length || res.links.length) {
            res.warnings.push(...store.importObjects(res.devices, res.links));
            store.select(res.devices.map((d) => d.id));
            store.runValidation();
          }
          const n = res.warnings.length;
          store.setFlash(
            res.devices.length
              ? `Pasted ${res.devices.length} devices and ${res.links.length} links from command output${n ? ` (${n} warning${n === 1 ? '' : 's'})` : ''}.`
              : 'Could not read any devices from the pasted command output.',
          );
        } catch {
          store.setFlash('Could not import the pasted command output.');
        }
        return;
      }

      // 2) CSV text → model objects via the shared CSV path.
      // preventDefault comes before the try: a parser/apply throw must not fall
      // through to the browser's or the internal paste.
      const csv = looksLikeCsv(src.text);
      if (csv) e.preventDefault();
      try {
        const res = csv
          ? importPastedCsv(src.text, store.defaultLayerId(), store.devicesAll())
          : null;
        if (!res) {
          if (internal) pasteInternal(e); // plain text isn't an import: paste the canvas copy
          return;
        }
        if (res.devices.length || res.links.length) res.warnings.push(...store.importObjects(res.devices, res.links));
        if (res.subnets.length || res.vlans.length) store.importSemantics(res.subnets, res.vlans);
        if (res.devices.length) store.select(res.devices.map((d) => d.id));
        store.runValidation();
        if (res.warnings.length) {
          const n = res.warnings.length;
          store.setFlash(`Pasted with ${n} warning${n === 1 ? '' : 's'}: ${res.warnings[0]}`);
        } else if (res.devices.length > 1 && src.text.trimStart().startsWith(exportInventoryCsv([]).trim())) {
          // As it is written by a copy in another tab.
          store.setFlash(`Pasted ${res.devices.length} devices from another tab. Connections and ports are not copied between tabs.`);
        }
      } catch {
        store.setFlash('Could not import the pasted table.');
      }
    }

    // The native copy/cut that follows a canvas ⌘C/⌘X writes the marker.
    function onCopyOrCut(e: ClipboardEvent) {
      if (isTextTarget(e.target)) return; // field copy is native
      if (!activeCanvas() || !useProjectStore.getState().hasClipboard()) return;
      writeMarkerOnEvent(e);
    }

    const catcher = isWebKit() ? pasteCatcher() : null;
    window.addEventListener('paste', onPaste);
    window.addEventListener('copy', onCopyOrCut);
    window.addEventListener('cut', onCopyOrCut);
    return () => {
      catcher?.remove();
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('copy', onCopyOrCut);
      window.removeEventListener('cut', onCopyOrCut);
    };
  }, []);
}
