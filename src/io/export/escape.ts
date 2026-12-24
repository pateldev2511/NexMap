const ESC: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};
export function escapeXml(s: string): string {
  // String(): a non-string that slipped past the types is still escaped, not thrown on.
  return String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]!);
}
