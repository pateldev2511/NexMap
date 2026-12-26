/** The small places in the app that show a project's logo. Each is nothing for a project without one. */
import { useMemo } from 'react';
import { useResolvedTheme } from '@/lib/settings';
import { documentBrand, hasPicture, logoName } from '@/model/logo';
import type { NexMapDocument } from '@/model/types';
import { useProjectStore } from '@/store/projectStore';
import { requestDialog } from '@/ui/appEvents';
import { APP_PAPER, CANVAS_PAPER, LogoMark } from './LogoMark';
import { useBrand, useSoundBrand } from './useBrand';
import styles from './Logo.module.css';

/** Beside the project's name; opens the Logo window. */
export function TitleLogo() {
  const brand = useBrand();
  const theme = useResolvedTheme();
  if (!hasPicture(brand)) return null;
  return (
    <button type="button" className={styles.titleBtn} title="Change the logo" aria-label={`${logoName(brand)}. Change it`} onClick={() => requestDialog({ dialog: 'logo' })}>
      <LogoMark brand={brand} paper={APP_PAPER[theme]} decorative />
    </button>
  );
}

/** In the corner of a presentation. */
export function LogoCorner() {
  const brand = useBrand();
  const theme = useResolvedTheme();
  const blueprint = useProjectStore((s) => s.projection === 'blueprint');
  if (!hasPicture(brand)) return null;
  return (
    <div className={styles.corner}>
      <LogoMark brand={brand} side={200} paper={blueprint ? CANVAS_PAPER.blueprint : CANVAS_PAPER[theme]} />
    </div>
  );
}

/** On the card of an autosaved project. */
export function CardLogo({ doc }: { doc: NexMapDocument }) {
  const theme = useResolvedTheme();
  // A draft may come from an older build or be damaged. Read once: its pictures are known by their object.
  const raw = useMemo(() => (doc?.project ? documentBrand(doc) : null), [doc]);
  const brand = useSoundBrand(raw);
  if (!hasPicture(brand)) return null;
  return (
    <span className={styles.card}>
      <LogoMark brand={brand} paper={APP_PAPER[theme]} decorative />
    </span>
  );
}

/** Among the project's details in the Inspector: what it looks like, and the way to change it. */
export function LogoField() {
  const brand = useBrand();
  const theme = useResolvedTheme();
  const shown = hasPicture(brand);
  return (
    <div className={styles.detail} role="group" aria-label="Logo">
      <span className={styles.detailLabel}>Logo</span>
      <button type="button" className={styles.detailBtn} onClick={() => requestDialog({ dialog: 'logo' })}>
        {shown && (
          <span className={styles.card}>
            <LogoMark brand={brand} paper={APP_PAPER[theme]} decorative />
          </span>
        )}
        <span>{shown || brand?.organisation ? `${brand?.organisation || 'Change the logo'}…` : 'Add a logo…'}</span>
      </button>
    </div>
  );
}
