/** What a typed amount means for a field that can't be negative. Blank clears it. */
export function amountOrNone(raw: string): number | undefined {
  const v = Number(raw);
  return raw.trim() === '' || !Number.isFinite(v) ? undefined : Math.max(0, v);
}

/** The same, for a limit or rating: zero (or less) also means "not set". */
export function positiveOrNone(raw: string): number | undefined {
  return amountOrNone(raw) || undefined;
}
