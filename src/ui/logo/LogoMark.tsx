import { logoFor, logoName, type Brand } from '@/model/logo';
import { usePictureUrl } from '@/pictures/shown';
import styles from './Logo.module.css';

/** What the logo stands on in the app. As in styles/global.css, where a browser can't be asked quickly. */
export const APP_PAPER = { light: '#ffffff', dark: '#11161f' } as const;

/** The same of the canvas, and of blueprint paper (canvas/blueprintArt.ts, too large to load for a colour). */
export const CANVAS_PAPER = { light: '#eef1f6', dark: '#0d1117', blueprint: '#123e6b' } as const;

/**
 * A project's logo at a small size, on `paper`. Nothing when there is no picture, or it isn't
 * checked yet. `decorative` where the project or the organisation is named beside it.
 */
export function LogoMark({ brand, paper, side = 96, decorative, className }: {
  brand: Brand | null;
  paper: string;
  /** How long its longest side is at most, in CSS pixels. */
  side?: number;
  decorative?: boolean;
  className?: string;
}) {
  const choice = logoFor(brand, paper);
  const url = usePictureUrl(choice?.picture, side);
  if (!choice || !brand || !url) return null;
  return (
    <img
      className={`${styles.mark} ${choice.plate ? styles.plate : ''} ${className ?? ''}`}
      style={choice.plate ? { background: choice.plate } : undefined}
      src={url}
      alt={decorative ? '' : logoName(brand)}
      width={choice.picture.width}
      height={choice.picture.height}
      draggable={false}
      decoding="async"
      data-testid="project-logo"
    />
  );
}
