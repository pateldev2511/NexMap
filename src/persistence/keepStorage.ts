/**
 * Ask the browser to keep NexMap's data. Without this, site storage is "best effort": when the
 * disk runs low a browser may delete autosaves and version history without a word.
 */

/** Firefox answers this request with a permission popup; the others decide silently. */
const asksUser = () => /firefox/i.test(navigator.userAgent);

export async function isStorageKept(): Promise<boolean | null> {
  try {
    return (await navigator.storage?.persisted?.()) ?? null;
  } catch {
    return null;
  }
}

/** Returns whether it is kept now; null when the browser has no say in it. */
export async function keepStorage(): Promise<boolean | null> {
  try {
    if ((await isStorageKept()) === true) return true;
    return (await navigator.storage?.persist?.()) ?? null;
  } catch {
    return null;
  }
}

let asked = false;
/** Once there is work to lose, quietly ask — but never with a popup out of the blue. */
export function keepStorageQuietly(): void {
  if (asked || asksUser()) return;
  asked = true;
  void keepStorage();
}
