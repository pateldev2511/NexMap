import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import changelog from '../../CHANGELOG.md?raw';
import { APP_VERSION } from '@/model/schema';
import { NexMapLogo } from '@/ui/deck/NexMapLogo';
import shared from '@/ui/dialogs/ImportDialog.module.css';
import { useModalDialog } from '@/ui/dialogs/useModalDialog';
import { NexIcon } from '@/ui/icons/NexIcon';
import { tourOf, type TourKey } from '@/tour/tour';
import { newsSince, partsOf, readNews, type Block, type News, type Span } from './notes';
import styles from './WhatsNew.module.css';

const PARTS = [
  { key: 'fresh', label: 'New' },
  { key: 'fixed', label: 'Fixed' },
] as const;
type Part = (typeof PARTS)[number]['key'];

function Words({ spans }: { spans: readonly Span[] }) {
  return spans.map((s, i) => {
    let words: ReactNode = s.code ? <code key={i}>{s.text}</code> : s.text;
    if (s.link)
      words = (
        <a key={i} href={s.link} target="_blank" rel="noreferrer noopener">
          {words}
        </a>
      );
    return s.bold ? <strong key={i}>{words}</strong> : <span key={i}>{words}</span>;
  });
}

/** Notes as headings, paragraphs and lists. `Heading` is one level under what stands above them. */
function Notes({ blocks }: { blocks: readonly Block[] }) {
  const out: ReactNode[] = [];
  let items: Block[] = [];
  const list = (key: number) => {
    if (items.length) out.push(<ul key={`l${key}`}>{items.map((b, i) => <li key={i}><Words spans={b.spans} /></li>)}</ul>);
    items = [];
  };
  blocks.forEach((b, i) => {
    if (b.kind === 'item') return void items.push(b);
    list(i);
    out.push(b.kind === 'heading' ? <h4 key={i}><Words spans={b.spans} /></h4> : <p key={i}><Words spans={b.spans} /></p>);
  });
  list(blocks.length);
  return out;
}

/**
 * What a newer version brought, once after the update and any time from the menu. The notes are
 * the changelog of this very build, so they are there offline too.
 */
export function WhatsNewDialog({ before = null, onClose, onTour }: { /** The version that ran here until now. */ before?: string | null; onClose: () => void; /** Show what is new, on a sample. */ onTour?: (key: TourKey) => void }) {
  const { titleId, dialogProps } = useModalDialog(onClose);
  const all = useMemo(() => readNews(changelog), []);
  const parts = useMemo(() => {
    const news = newsSince(all, before, APP_VERSION);
    const of = (part: Part): News[] => news.map((n) => ({ ...n, blocks: partsOf(n)[part] })).filter((n) => n.blocks.length > 0);
    return { fresh: of('fresh'), fixed: of('fixed') };
  }, [all, before]);
  const tour = tourOf([...parts.fresh, ...parts.fixed].map((n) => n.version));
  const [part, setPart] = useState<Part>(parts.fresh.length > 0 ? 'fresh' : 'fixed');
  const [everything, setEverything] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const tabs = useRef<Partial<Record<Part, HTMLButtonElement | null>>>({});
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [part, everything]);

  const count = (k: Part) => parts[k].reduce((n, v) => n + v.blocks.filter((b) => b.kind === 'item').length, 0);
  const both = parts.fresh.length > 0 && parts.fixed.length > 0 && !everything;
  const shown = parts[part];
  const several = shown.length > 1 || (shown[0] !== undefined && shown[0].version !== APP_VERSION);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next: Part = part === 'fresh' ? 'fixed' : 'fresh';
    setPart(next);
    tabs.current[next]?.focus();
  };

  return (
    <div className={shared.overlay} onClick={onClose}>
      <div className={`${shared.dialog} ${styles.dialog}`} {...dialogProps} onClick={(e) => e.stopPropagation()}>
        <div className={styles.head}>
          <span aria-hidden="true">
            <NexMapLogo size={38} showWordmark={false} />
          </span>
          <div className={styles.titles}>
            <h2 id={titleId}>{everything ? 'All versions' : `What’s new in ${APP_VERSION}`}</h2>
            <p>{everything ? `You have ${APP_VERSION}.` : before ? `You had ${before}. Your projects are as you left them.` : 'Your projects are as you left them.'}</p>
          </div>
          {both && (
            <div className={styles.tabs} role="tablist" aria-label="Kind of change" onKeyDown={onKeyDown}>
              {PARTS.map((p) => (
                <button
                  key={p.key}
                  ref={(el) => void (tabs.current[p.key] = el)}
                  type="button"
                  role="tab"
                  id={`news-tab-${p.key}`}
                  aria-controls="news-panel"
                  aria-selected={part === p.key}
                  aria-label={`${p.label}, ${count(p.key)}`}
                  tabIndex={part === p.key ? 0 : -1}
                  onClick={() => setPart(p.key)}
                >
                  {p.label}
                  <small>{count(p.key)}</small>
                </button>
              ))}
            </div>
          )}
          <button className={shared.close} onClick={onClose} aria-label="Close">
            <NexIcon name="close" />
          </button>
        </div>
        <div
          ref={body}
          className={styles.body}
          id="news-panel"
          tabIndex={0}
          {...(both ? { role: 'tabpanel', 'aria-labelledby': `news-tab-${part}` } : { role: 'region', 'aria-labelledby': titleId })}
        >
          {everything
            ? all.map((n, i) => (
                <details key={n.version} className={styles.version} open={i === 0}>
                  <summary>
                    {n.version}
                    <span>{n.date}</span>
                  </summary>
                  <div>
                    <Notes blocks={n.blocks} />
                  </div>
                </details>
              ))
            : shown.map((n) => (
                <section key={n.version}>
                  {several && <h3>{n.version}</h3>}
                  <Notes blocks={n.blocks} />
                </section>
              ))}
          {!everything && shown.length === 0 && <p>There are no notes for this version.</p>}
        </div>
        <div className={shared.foot}>
          <button className={shared.btn} onClick={() => setEverything((v) => !v)}>
            {everything ? 'This version' : 'All versions'}
          </button>
          {tour && onTour && !everything && (
            <button className={shared.btn} title="A short tour on a sample. Your projects are not touched." onClick={() => onTour(tour)}>
              Show me
            </button>
          )}
          <button className={`${shared.btn} ${shared.primary}`} onClick={onClose}>
            Continue
          </button>
        </div>
      </div>
    </div>
  );
}
