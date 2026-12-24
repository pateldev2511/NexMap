const ESC: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};
/** Characters XML cannot carry even escaped, and unpaired surrogates (encodeURIComponent throws on those). */
const NOT_XML =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

export function escapeXml(s: string): string {
  // String(): a non-string that slipped past the types is still escaped, not thrown on.
  return String(s ?? '')
    .replace(NOT_XML, '')
    .replace(/[&<>"']/g, (c) => ESC[c]!);
}
