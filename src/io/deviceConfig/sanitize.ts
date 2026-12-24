/**
 * Text from a project file, made safe to sit inside a device configuration.
 *
 * A config is a list of commands, so a name that smuggles in a line break is not a
 * cosmetic problem: it is an extra command. Everything here is an allow-list. What
 * isn't a letter, a digit or one of a few harmless marks never reaches the output:
 * no line breaks, quotes, backslashes, `$`, `;`, `#`, `!`, `[` or `{`, and no `?`,
 * which asks for help even in the middle of a pasted line.
 */

const asText = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Longest raw value looked at; names are short, so more than this is noise. */
const MAX_RAW = 2000;

/** Accented letters become plain ones ("Zürich" → "Zurich"). */
const plain = (value: unknown): string =>
  asText(value).slice(0, MAX_RAW).normalize('NFKD').replace(/[̀-ͯ]/g, '');

/** Free text (descriptions, comments): one line, harmless marks only. */
export function safeText(value: unknown, max = 120): string {
  return plain(value)
    .replace(/[^A-Za-z0-9 ._:/()+,-]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, max)
    .trim();
}

/** A host name: letters, digits and hyphens, starting with a letter. '' when nothing usable is left. */
export function safeHostname(value: unknown, max = 63): string {
  return plain(value)
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^[^A-Za-z]+/, '')
    .slice(0, max)
    .replace(/-+$/, '');
}

/** A VLAN name: one word of letters, digits, `_` and `-`. */
export function safeVlanName(value: unknown, max = 32): string {
  return plain(value)
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, max)
    .replace(/-+$/, '');
}

/** A port name as one token. Whether it is a real port name is the syntax's call. */
export function safePortName(value: unknown): string {
  return plain(value).replace(/[^A-Za-z0-9/.:_-]+/g, '').slice(0, 40);
}

/**
 * The last gate: whatever a generator hands over leaves as one line of printable
 * ASCII, even if a future edit forgets one of the functions above.
 */
export function oneLine(line: string): string {
  return line.replace(/[^\x20-\x7e]+/g, ' ').replace(/\?/g, '');
}

/** A file name with no path, no surprises on Windows, and never empty. */
export function safeFileStem(value: unknown): string {
  const stem = plain(value)
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  if (!stem) return 'device';
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(stem) ? `${stem}-device` : stem;
}
