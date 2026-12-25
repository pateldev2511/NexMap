import { useEffect, useMemo, useState } from 'react';
import type { HandoffPage } from '@/io/export/handoff';
import { MIN_LEGIBLE_PT, pageFit, pageNumbers, signedSvg, type PageSize } from '@/io/export/pdf';
import { NexIcon } from '@/ui/icons/NexIcon';
import styles from './HandoffPages.module.css';

const url = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const ptText = (pt: number) => (pt < 1 ? 'under 1' : String(Math.round(pt * 10) / 10));

/**
 * The pages of a handoff before it is made: how each looks on its paper, how large its text
 * prints, and which of them to make.
 */
export function HandoffPages({ pages, pageSize, onSkip }: { pages: readonly HandoffPage[]; pageSize: PageSize; onSkip: (key: string, out: boolean) => void }) {
  const [at, setAt] = useState(pages[0]!.key);
  const i = Math.max(0, pages.findIndex((p) => p.key === at));
  const page = pages[i]!;
  useEffect(() => {
    if (page.key !== at) setAt(page.key);
  }, [page.key, at]);
  const opts = useMemo(() => ({ pageSize, orientation: 'landscape' as const }), [pageSize]);
  const { numberOf } = useMemo(() => pageNumbers(pages.filter((p) => !p.skipped), opts), [pages, opts]);
  const fits = useMemo(() => new Map(pages.map((p) => [p.key, pageFit(p, opts)])), [pages, opts]);
  const fit = fits.get(page.key)!;
  const drawing = useMemo(() => url(signedSvg(page, numberOf)), [page, numberOf]);
  const legend = useMemo(() => page.legend && url(page.legend), [page]);
  const small = (p: HandoffPage) => fits.get(p.key)!.pt < MIN_LEGIBLE_PT;
  const total = fit.area.h + 44;
  const size = (p: HandoffPage) => (p.kind === 'racks' ? 'a list' : `text ${ptText(fits.get(p.key)!.pt)} pt`);

  return (
    <div className={styles.handoff}>
      <figure className={styles.preview}>
        {/* The sheet at its own shape, with the parts where they print. */}
        <div className={styles.sheet} style={{ aspectRatio: `${fit.area.w} / ${total}`, opacity: page.skipped ? 0.45 : 1 }} data-testid="page-preview">
          <b>{page.title}</b>
          <img src={drawing} alt={`Page ${page.title}`} style={{ height: `${((fit.area.h - fit.listH - fit.legendH) / total) * 100}%` }} />
          {legend && <img src={legend} alt="" className={styles.legend} style={{ height: `${(fit.legendH / total) * 100}%` }} />}
          {fit.rows > 0 && <div className={styles.links} style={{ height: `${(fit.listH / total) * 100}%` }} aria-hidden="true" />}
        </div>
        <figcaption>
          <button type="button" aria-label="Page before" disabled={i === 0} onClick={() => setAt(pages[i - 1]!.key)}>
            <NexIcon name="chevron-up" style={{ transform: 'rotate(-90deg)' }} />
          </button>
          <span aria-live="polite">
            {page.skipped ? 'Left out' : `Page ${numberOf.get(page.title)}`}: {page.title}, {size(page)}
            {small(page) && page.kind !== 'racks' ? ', too small to read' : ''}
            {page.arranged ? ', arranged for paper' : ''}
          </span>
          <button type="button" aria-label="Page after" disabled={i === pages.length - 1} onClick={() => setAt(pages[i + 1]!.key)}>
            <NexIcon name="chevron-down" style={{ transform: 'rotate(-90deg)' }} />
          </button>
        </figcaption>
      </figure>
      <ul className={styles.pages} aria-label="Pages">
        {pages.map((p) => (
          <li key={p.key} className={p.key === page.key ? styles.on : undefined}>
            <input type="checkbox" checked={!p.skipped} aria-label={`Include ${p.title}`} onChange={(e) => onSkip(p.key, !e.target.checked)} />
            <button type="button" onClick={() => setAt(p.key)} aria-current={p.key === page.key ? 'page' : undefined}>
              <span className={styles.title}>{p.title}</span>
              <small className={!p.skipped && small(p) && p.kind !== 'racks' ? styles.small : undefined}>
                {!p.skipped && small(p) && p.kind !== 'racks' && <NexIcon name="warning" size={11} />}
                {p.devices} device{p.devices === 1 ? '' : 's'}, {size(p)}
              </small>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
