/**
 * Requests between the app shell and its panels to open a piece of chrome.
 *
 * Dialogs are mounted (and lazy-loaded) by App, but the buttons that open some of
 * them live deep in panels that App doesn't pass props to; and the bottom panel
 * owns its own tabs, which the command palette (in App) needs to open. A tiny
 * typed emitter keeps both free of prop-drilling and keeps the request out of the
 * project store, which holds the design and nothing about the chrome.
 *
 * 'subnet-calc', 'compare', 'labels', 'configs', 'history', 'import', 'tidy-sites', 'rack-gear', 'new', 'join', 'ports' and 'logo' are answered by App;
 * 'path-check' by the bottom panel.
 */
export type AppDialog = 'subnet-calc' | 'compare' | 'path-check' | 'labels' | 'configs' | 'history' | 'import' | 'tidy-sites' | 'rack-gear' | 'new' | 'join' | 'ports' | 'logo';

export interface AppDialogRequest {
  dialog: AppDialog;
  /** Subnet calculator only: the CIDR to open on. */
  cidr?: string;
  /** Labels only: the rack to open on (every rack when absent). */
  rackId?: string;
  /** Labels only: the area to open on, by its key ('' for the racks without one). */
  areaId?: string;
  /** Device configs, and ports and parts: the device to open on. */
  deviceId?: string;
  /** Ports and parts only: more devices that a layout chosen there is for. */
  deviceIds?: readonly string[];
  /** What goes in between only: the cable or the connection that is there. */
  cableId?: string;
  linkId?: string;
  /** Import only: command output to review, as if pasted into the dialog. */
  text?: string;
}

type Listener = (request: AppDialogRequest) => void;

const listeners = new Set<Listener>();

/** Ask the app shell to open a dialog. A no-op when nothing is listening. */
export function requestDialog(request: AppDialogRequest): void {
  for (const listener of [...listeners]) listener(request);
}

/** Listen for dialog requests; returns the function that stops listening. */
export function onDialogRequest(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
