/**
 * A small XML reader for untrusted parts of Office-style files. It builds a plain tree
 * and nothing else: no DTDs (a document type declaration is refused, so there are no
 * entities to expand or fetch), no namespaces, no recursion, and caps on depth and
 * nodes. Subtrees the caller has no use for are skipped without being built.
 */
export interface XmlNode {
  /** Local name, prefix dropped: "r:id" keeps its prefix in `attrs`. */
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  /** Character data directly inside this element. */
  text: string;
}

export class XmlError extends Error {}

export interface XmlLimits {
  depth: number;
  nodes: number;
  /** Character data kept per element. */
  text: number;
  /** Characters kept per attribute (4,000 when absent). */
  attr?: number;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeXmlText(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|lt|gt|quot|apos));/gi, (m, dec, hex, name) => {
    if (name) return ENTITIES[String(name).toLowerCase()] ?? m;
    const code = dec ? Number(dec) : parseInt(String(hex), 16);
    const ok = code === 9 || code === 10 || code === 13 || (code >= 32 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff));
    return ok ? String.fromCodePoint(code) : '';
  });
}

const NAME = /^[\w.:-]+/;
const ATTR = /([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
/** What to step over where no attribute begins. In one go, so that a long run can't be tried from every letter. */
const NOT_ATTR = /[\w.:-]+\s*|\s+|[^\w.:\s-]/y;
const MAX_ATTR = 4_000;

function readAttrs(body: string, from: number, most: number): Record<string, string> {
  const attrs: Record<string, string> = Object.create(null) as Record<string, string>;
  for (let at = from; at < body.length; ) {
    ATTR.lastIndex = NOT_ATTR.lastIndex = at;
    const m = ATTR.exec(body);
    if (m) {
      attrs[m[1]!] = decodeXmlText((m[2] ?? m[3] ?? '').slice(0, most));
      at = ATTR.lastIndex;
    } else at = NOT_ATTR.exec(body) ? NOT_ATTR.lastIndex : at + 1;
  }
  return attrs;
}

function localName(raw: string): string {
  const i = raw.indexOf(':');
  return i < 0 ? raw : raw.slice(i + 1);
}

/** Where the tag that starts before `i` ends, minding ">" inside quoted values. */
function tagEnd(xml: string, i: number): number {
  let quote = '';
  for (; i < xml.length; i++) {
    const c = xml[i]!;
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '>') return i;
  }
  return -1;
}

/**
 * Parse `xml` into its root element. `skip` is asked about each element as it opens;
 * true drops it with everything inside. Throws XmlError on malformed or over-limit input.
 */
export function parseXml(
  xml: string,
  limits: XmlLimits,
  skip: (name: string, attrs: Record<string, string>) => boolean = () => false,
): XmlNode {
  const top: XmlNode = { name: '', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [top];
  const broken = () => new XmlError('Part of the file is not valid XML.');
  let nodes = 0;
  /** Open elements inside a skipped subtree; 0 when not skipping. */
  let skipping = 0;
  let i = 0;

  const addText = (raw: string, decode: boolean) => {
    if (skipping || stack.length < 2 || !raw) return;
    const node = stack[stack.length - 1]!;
    const room = limits.text - node.text.length;
    if (room > 0) node.text += (decode ? decodeXmlText(raw.slice(0, room * 8)) : raw).slice(0, room);
  };

  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    if (lt < 0) break;
    addText(xml.slice(i, lt), true);
    if (xml.startsWith('<!--', lt)) {
      const e = xml.indexOf('-->', lt + 4);
      if (e < 0) throw broken();
      i = e + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', lt)) {
      const e = xml.indexOf(']]>', lt + 9);
      if (e < 0) throw broken();
      addText(xml.slice(lt + 9, e), false);
      i = e + 3;
      continue;
    }
    if (xml.startsWith('<?', lt)) {
      const e = xml.indexOf('?>', lt + 2);
      if (e < 0) throw broken();
      i = e + 2;
      continue;
    }
    if (xml.startsWith('<!', lt)) {
      throw new XmlError('The file contains a document type declaration, which NexMap does not read.');
    }
    const gt = tagEnd(xml, lt + 1);
    if (gt < 0) throw broken();
    i = gt + 1;

    if (xml[lt + 1] === '/') {
      if (skipping) {
        skipping--;
        continue;
      }
      const name = localName(xml.slice(lt + 2, gt).trim());
      if (stack.length < 2 || stack[stack.length - 1]!.name !== name) throw broken();
      stack.pop();
      continue;
    }

    const selfClosing = xml[gt - 1] === '/';
    if (skipping) {
      if (!selfClosing) skipping++;
      continue;
    }
    const body = xml.slice(lt + 1, selfClosing ? gt - 1 : gt);
    const name = localName(NAME.exec(body.slice(0, 200))?.[0] ?? '');
    if (!name) throw broken();
    const attrs = readAttrs(body, 0, limits.attr ?? MAX_ATTR);
    if (skip(name, attrs)) {
      if (!selfClosing) skipping = 1;
      continue;
    }
    if (++nodes > limits.nodes) throw new XmlError('The drawing is too large to import.');
    const node: XmlNode = { name, attrs, children: [], text: '' };
    stack[stack.length - 1]!.children.push(node);
    if (!selfClosing) {
      stack.push(node);
      if (stack.length > limits.depth) throw new XmlError('The drawing is nested too deeply to import.');
    }
  }
  const root = top.children[0];
  if (skipping || stack.length !== 1 || !root) throw broken();
  return root;
}

export const child = (n: XmlNode | undefined, name: string): XmlNode | undefined =>
  n?.children.find((c) => c.name === name);
export const childrenOf = (n: XmlNode | undefined, name: string): XmlNode[] =>
  n?.children.filter((c) => c.name === name) ?? [];
