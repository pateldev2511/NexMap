import { WEBSITE } from '@/lib/links';

/** Text in which NexMap's own address is a link. No other address ever becomes one. */
export function LinkedText({ text }: { text: string }) {
  const at = text.indexOf(WEBSITE);
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <a
        href={WEBSITE}
        target="_blank"
        rel="noreferrer noopener"
        // Toasts let clicks through to the page behind and close when clicked.
        style={{ color: 'inherit', pointerEvents: 'auto', overflowWrap: 'anywhere' }}
        onClick={(e) => e.stopPropagation()}
      >
        {WEBSITE.replace(/^https:\/\/|\/$/g, '')}
      </a>
      {text.slice(at + WEBSITE.length)}
    </>
  );
}
