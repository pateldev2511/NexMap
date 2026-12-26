/**
 * What is new, read from CHANGELOG.md. Only the little Markdown the changelog uses is
 * understood, and it becomes plain data that React shows as text: nothing in it is ever markup.
 */
import { REPOSITORY } from '@/lib/links';

/** Words that look alike. */
export interface Span {
  text: string;
  bold?: boolean;
  code?: boolean;
  /** An address of NexMap's own repository. A link to anywhere else is shown as its words. */
  link?: string;
}
export interface Block {
  kind: 'heading' | 'paragraph' | 'item';
  spans: Span[];
}
export interface News {
  version: string;
  date: string;
  blocks: Block[];
}

type Version = [number, number, number];
export function parseVersion(raw: string | null | undefined): Version | null {
  const m = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(raw ?? '');
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
/** Below nought when `a` is the older one. Nought too when one of them is no version. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [parseVersion(a), parseVersion(b)];
  if (!x || !y) return 0;
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

const isOurs = (url: string) => (url === REPOSITORY || /^[/#?]/.test(url.slice(REPOSITORY.length))) && url.startsWith(REPOSITORY) && !/\.\.|%2e|[^\x21-\x7e]|["\\<>`]/i.test(url);
const join = (spans: readonly Span[]) => spans.map((s) => s.text).join('');

/** One line of text as its spans. */
export function readSpans(text: string): Span[] {
  const out: Span[] = [];
  let bold = false;
  const push = (raw: string, more: Pick<Span, 'code' | 'link'> = {}) => {
    // Characters that reorder or hide text have no place here.
    const t = raw.replace(/[\p{Cc}\p{Cf}]/gu, '');
    if (t) out.push({ text: t, ...(bold ? { bold } : {}), ...more });
  };
  const TOKEN = /\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let at = 0;
  for (let m = TOKEN.exec(text); m; m = TOKEN.exec(text)) {
    push(text.slice(at, m.index));
    at = TOKEN.lastIndex;
    if (m[0] === '**') {
      // One that is never closed is two stars.
      if (bold || text.indexOf('**', at) >= 0) bold = !bold;
      else push('**');
    } else if (m[1] !== undefined) push(m[1], { code: true });
    else push(m[2]!.replace(/`/g, ''), isOurs(m[3]!) ? { link: m[3]! } : {});
  }
  push(text.slice(at));
  return out;
}

export function readBlocks(text: string): Block[] {
  const out: Block[] = [];
  let open: { kind: 'paragraph' | 'item'; words: string } | null = null;
  const close = () => {
    if (open) out.push({ kind: open.kind, spans: readSpans(open.words) });
    open = null;
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const heading = /^#{1,6}\s+(.+)$/.exec(line);
    const item = /^[-*]\s+(.+)$/.exec(line);
    if (!line) close();
    else if (heading) {
      close();
      out.push({ kind: 'heading', spans: readSpans(heading[1]!) });
    } else if (item) {
      close();
      open = { kind: 'item', words: item[1]! };
    } else if (open) (open as { words: string }).words += ` ${line}`; // a long line goes on in the next one
    else open = { kind: 'paragraph', words: line };
  }
  close();
  return out;
}

/** Every version in a changelog, in its order. What has no number yet isn't one. */
export function readNews(changelog: string): News[] {
  return changelog
    .split(/^## /m)
    .slice(1)
    .flatMap((part) => {
      const end = part.indexOf('\n');
      const title = /^\[?(\d+\.\d+\.\d+)\]?(?:\s+-\s+(\d{4}-\d\d-\d\d))?/.exec(part);
      return title ? [{ version: title[1]!, date: title[2] ?? '', blocks: end < 0 ? [] : readBlocks(part.slice(end)) }] : [];
    });
}

/**
 * What came after the version that ran here before, up to this one, the newest first. Without a
 * word of that one, this version alone.
 */
export function newsSince(all: readonly News[], before: string | null, now: string): News[] {
  const known = all.filter((n) => compareVersions(n.version, now) <= 0).sort((a, b) => compareVersions(b.version, a.version));
  return parseVersion(before) ? known.filter((n) => compareVersions(n.version, before!) > 0) : known.slice(0, 1);
}

/** What it brings, and what it puts right. */
export function partsOf(news: News): { fresh: Block[]; fixed: Block[] } {
  const parts = { fresh: [] as Block[], fixed: [] as Block[] };
  let at = parts.fresh;
  for (const b of news.blocks) {
    if (b.kind === 'heading') {
      at = /^(?:fixed|fixes|put right)$/i.test(join(b.spans).trim()) ? parts.fixed : parts.fresh;
      if (at === parts.fixed) continue; // its own tab says it already
    }
    at.push(b);
  }
  return parts;
}
