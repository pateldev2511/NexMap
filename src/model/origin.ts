/**
 * Which NexMap made a file. The web app and the desktop app are separate products whose
 * projects are not interchangeable, so each marks what it writes (`madeWith`, at the top of
 * the file and of a password envelope) and refuses what the other wrote. A file without the
 * mark is from before there was one, and opens as it always did.
 */
import { WEBSITE } from '@/lib/links';

export const MADE_WITH = 'nexmap-web';
const DESKTOP = 'nexmap-desktop';

/** Shown wherever a desktop file is refused. The address becomes a link (see LinkedText). */
export const DESKTOP_FILE_MESSAGE =
  'This file was made with the NexMap desktop app. Desktop and web projects are separate, ' +
  `so it can’t be used here. Open it in the desktop app: ${WEBSITE}`;

/** Is this parsed file, or password envelope, marked as the desktop app's? */
export const isDesktopFile = (parsed: unknown): boolean =>
  typeof parsed === 'object' &&
  parsed !== null &&
  (parsed as { madeWith?: unknown }).madeWith === DESKTOP;

/** The same for text of any kind. Cheap unless the desktop app is mentioned in it. */
export function isDesktopFileText(text: string): boolean {
  if (!text.includes(DESKTOP)) return false;
  try {
    return isDesktopFile(JSON.parse(text));
  } catch {
    return false;
  }
}
