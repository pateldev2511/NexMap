/** Light colouring for the preview: a line becomes a few labelled pieces, never HTML. */
export type TokenKind = 'plain' | 'comment' | 'todo' | 'keyword' | 'string' | 'value';

export interface Token {
  kind: TokenKind;
  text: string;
}

const PIECE = /("[^"]*")|(^\s*(?:- )?[/a-z][\w./-]*)|((?<![\w/-])\d[\w./:,-]*)/gi;

export function highlightLine(line: string): Token[] {
  if (/^\s*[!#]/.test(line)) return [{ kind: line.includes('TODO:') ? 'todo' : 'comment', text: line }];
  const out: Token[] = [];
  let at = 0;
  for (const m of line.matchAll(PIECE)) {
    if (m.index > at) out.push({ kind: 'plain', text: line.slice(at, m.index) });
    out.push({ kind: m[1] ? 'string' : m[2] ? 'keyword' : 'value', text: m[0] });
    at = m.index + m[0].length;
  }
  if (at < line.length) out.push({ kind: 'plain', text: line.slice(at) });
  return out;
}
