/** Does a setting match what was typed? Every word must appear somewhere, in any order. */
export function matchesSetting(query: string, ...text: (string | undefined)[]): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = text.join(' ').toLowerCase();
  return words.every((w) => haystack.includes(w));
}
