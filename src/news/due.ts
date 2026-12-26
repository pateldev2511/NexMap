/** Whether a newer version runs in this browser for the first time. Small: the start of the app asks. */
import { readPref, writePref } from '@/lib/prefs';
import { APP_VERSION } from '@/model/schema';
import { compareVersions } from './notes';

export const LAST_VERSION = 'nexmap.lastVersion';

export interface NewsDue {
  /** The version that ran here before, or null when that was one that didn't write it down. */
  before: string | null;
}

/** Somebody came for something else: in a frame, or by an address that asks for something. */
function notNow(): boolean {
  try {
    return window.self !== window.top || !!window.location.search || !!window.location.hash;
  } catch {
    return true;
  }
}

/** What to show at this start, if anything. Never on a first visit; 'later' leaves it to the next ordinary start. */
export function newsDue(now = APP_VERSION): NewsDue | 'later' | null {
  const before = readPref(LAST_VERSION);
  // Versions up to 0.13.1 didn't write themselves down, but they did which designer was used.
  if (before === null) return readPref('nexmap.mode') === null ? null : notNow() ? 'later' : { before: null };
  return compareVersions(before, now) >= 0 ? null : notNow() ? 'later' : { before };
}

/** This version has run here. False when the browser didn't keep it: then nothing is shown, or it would be every time. */
export function rememberVersion(now = APP_VERSION): boolean {
  const before = readPref(LAST_VERSION);
  // An older version that comes back, from an old tab or cache, doesn't count.
  if (before !== null && compareVersions(before, now) >= 0) return true;
  return writePref(LAST_VERSION, now);
}
