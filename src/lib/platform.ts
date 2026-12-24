/** Keyboard hints in the words of the computer NexMap is running on. */
export const IS_MAC =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '');

/** A shortcut written with Mac symbols ("⌘⇧Z"), as this keyboard labels it ("Ctrl+Shift+Z"). */
export function keys(mac: string, isMac = IS_MAC): string {
  if (isMac) return mac;
  return mac
    .replace(/⌘/g, 'Ctrl+')
    .replace(/⇧/g, 'Shift+')
    .replace(/⌥/g, 'Alt+')
    .replace(/⌫/g, 'Delete');
}
