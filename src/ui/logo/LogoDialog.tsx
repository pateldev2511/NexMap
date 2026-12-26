import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { emptyPicker } from '@/lib/emptyPicker';
import { useResolvedTheme } from '@/lib/settings';
import {
  documentBrand,
  hasPicture,
  logoFor,
  MAX_ORGANISATION,
  sameBrand,
  wholeLogo,
  type Brand,
  type LogoSide,
} from '@/model/logo';
import { loadDocument } from '@/model/migrate';
import { PictureCancelled, PictureError, takePicture } from '@/pictures/pipeline';
import { rememberPicture, usePictureState } from '@/pictures/shown';
import { noRoomFor, PICTURE_KIND, type PictureAsset } from '@/pictures/stored';
import { readDefaultLogo, writeDefaultLogo } from '@/persistence/defaultLogo';
import { readDrafts } from '@/persistence/draft';
import { isProtected } from '@/persistence/vault';
import { useProjectStore } from '@/store/projectStore';
import { announce } from '@/ui/announce';
import shared from '@/ui/dialogs/ImportDialog.module.css';
import { useModalDialog } from '@/ui/dialogs/useModalDialog';
import { NexIcon } from '@/ui/icons/NexIcon';
import styles from './Logo.module.css';
import { APP_PAPER, LogoMark } from './LogoMark';
import { useBrand } from './useBrand';


const ACCEPT = '.png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml';
/** The backgrounds the two previews stand on: white paper, and the dark screen. */
const PAPER: Record<LogoSide, string> = { light: '#ffffff', dark: '#0d1117' };
const TITLE: Record<LogoSide, string> = { light: 'For light backgrounds', dark: 'For dark backgrounds' };
const OTHER: Record<LogoSide, LogoSide> = { light: 'dark', dark: 'light' };

/** What a preview shows, in words. */
function about(brand: Brand | null, side: LogoSide): string {
  const choice = logoFor(brand, PAPER[side]);
  if (!choice) return side === 'light' ? 'Paper, documents and light screens.' : 'Dark screens, blueprints and dark pictures.';
  const plate = choice.plate ? ' It stands on a plate, because it would hardly be seen here without one.' : '';
  if (choice.borrowed) return `The one for ${OTHER[side]} backgrounds is used here too.${plate}`;
  return `${choice.picture.width.toLocaleString()} × ${choice.picture.height.toLocaleString()} pixels.${plate}`;
}

/** A picture somebody dropped or pasted, or SVG source copied as text. */
function pictureFrom(data: DataTransfer | null): Blob | null {
  const file = [...(data?.files ?? [])][0];
  if (file) return file;
  const text = data?.getData('text/plain') ?? '';
  return /<svg[\s>]/i.test(text.slice(0, 5000)) ? new Blob([text], { type: 'image/svg+xml' }) : null;
}

/**
 * The project's logo: a picture for light and one for dark backgrounds, each shown on what it
 * is for, and the organisation's name. Every change is one step to undo.
 */
export function LogoDialog({ onClose }: { onClose: () => void }) {
  const { titleId, dialogProps } = useModalDialog(onClose);
  const store = useProjectStore.getState;
  const brand = useBrand();
  const readOnly = useProjectStore((s) => s.readOnly);
  const theme = useResolvedTheme();
  const [busy, setBusy] = useState<LogoSide | null>(null);
  const [over, setOver] = useState<LogoSide | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [name, setName] = useState<string | null>(null);
  const [kept, setKept] = useState<Brand | null>(null);
  const [others, setOthers] = useState<{ id: string; name: string; brand: Brand }[] | null>(null);
  const inputs = { light: useRef<HTMLInputElement>(null), dark: useRef<HTMLInputElement>(null) };
  const projectInput = useRef<HTMLInputElement>(null);
  const shut = useRef(false);
  /** Ends the work on a picture when the window is closed. */
  const work = useRef<AbortController | null>(null);
  const raw = useProjectStore((s) => s.brand());
  const bad = [usePictureState(raw?.light), usePictureState(raw?.dark)].includes('bad');

  useEffect(() => {
    shut.current = false;
    void readDefaultLogo().then((b) => !shut.current && setKept(b));
    return () => {
      shut.current = true;
      work.current?.abort();
    };
  }, []);

  const say = (problem: string | null, more: string[] = []) => {
    setError(problem);
    setNotes(more);
    const text = [problem, ...more].filter(Boolean).join(' ');
    if (text) announce(text);
  };

  const take = useCallback(
    async (file: Blob | null, side: LogoSide) => {
      if (!file || store().readOnly) return;
      setBusy(side);
      setError(null);
      setNotes([]);
      const { docIdentity } = store();
      const mine = (work.current = new AbortController());
      try {
        const taken = await takePicture(file, mine.signal);
        const picture: PictureAsset = { ...taken.picture, kind: PICTURE_KIND };
        // The project was replaced while the picture was being read.
        if (store().docIdentity !== docIdentity) return;
        const label = store().brand()?.[side] ? 'Replace the logo' : 'Add a logo';
        const full = noRoomFor(store().getDocument().assets, [picture]);
        if (full) return void (shut.current || say(full));
        rememberPicture(picture, taken.small);
        store().setLogo({ [side]: picture }, `${label} ${TITLE[side].toLowerCase()}`);
        if (!shut.current) say(null, taken.notes);
        announce(`Logo ${TITLE[side].toLowerCase()} added.`);
      } catch (e) {
        if (!shut.current && !(e instanceof PictureCancelled)) say(e instanceof PictureError ? e.message : 'This picture could not be used. Try another one.');
      } finally {
        if (!shut.current) setBusy(null);
      }
    },
    [store],
  );
  /** Where a picture goes that wasn't dropped on one of the two: the first that is empty. */
  const free = (): LogoSide => (brand?.light && !brand.dark ? 'dark' : 'light');

  function remove(side: LogoSide) {
    say(null);
    store().setLogo({ [side]: null }, `Remove the logo ${TITLE[side].toLowerCase()}`);
    announce(`Logo ${TITLE[side].toLowerCase()} removed.`);
    // The button that had the focus is gone.
    document.getElementById(`logo-choose-${side}`)?.focus();
  }

  function saveName() {
    if (name === null) return;
    store().setLogo({ organisation: name }, 'Change the organisation');
    setName(null);
  }

  async function keepForNew(on: boolean) {
    const next = on ? brand : null;
    const was = kept;
    setKept(next);
    if (await writeDefaultLogo(next)) return;
    setKept(was);
    say('This browser is not letting NexMap keep a logo for new projects.');
  }

  function copyFrom(from: Brand, project: string) {
    store().setLogo(wholeLogo(from), `Use the logo of ${project}`);
    setOthers(null);
    say(null);
    announce(`The logo of ${project} is used.`);
  }

  async function showOthers() {
    if (others) return setOthers(null);
    const read = await readDrafts();
    const here = store().getDocument().project.id;
    const found = (read.ok ? read.value : []).flatMap((d) => {
      // A project with a password keeps its logo to itself until it is opened.
      if (d.projectId === here || d.protected) return [];
      const theirs = documentBrand(d.doc);
      return theirs ? [{ id: d.projectId, name: d.name || 'Untitled project', brand: theirs }] : [];
    });
    setOthers(found);
  }

  async function fromFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text().catch(() => '');
    if (isProtected(text)) return say('This project has a password, so its logo can’t be read from here. Open the project, tick “Use for new projects” there, and take it from that.');
    const result = loadDocument(text);
    if (!result.ok) return say(`The logo could not be read from ${file.name}. ${result.message}`);
    const theirs = documentBrand(result.doc);
    if (!theirs) return say(`${result.doc.project.name || file.name} has no logo.`);
    copyFrom(theirs, result.doc.project.name || file.name);
  }

  const onPaste = (e: ClipboardEvent) => {
    e.stopPropagation();
    const file = pictureFrom(e.clipboardData);
    if (!file) return;
    // SVG source in the name field is still text to paste.
    if (e.target instanceof HTMLInputElement && e.clipboardData.files.length === 0) return;
    e.preventDefault();
    const side = (e.target as HTMLElement).closest<HTMLElement>('[data-side]')?.dataset.side as LogoSide | undefined;
    void take(file, side ?? free());
  };
  const dropOn = (side?: LogoSide) => ({
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setOver(side ?? null);
    },
    onDragLeave: () => setOver(null),
    onDrop: (e: DragEvent) => {
      // Always: a browser would open the file instead of this page.
      e.preventDefault();
      e.stopPropagation();
      setOver(null);
      const file = pictureFrom(e.dataTransfer);
      if (file) void take(file, side ?? free());
    },
  });

  const same = kept !== null && sameBrand(kept, brand);
  return (
    <div className={shared.overlay} onClick={onClose} {...dropOn()}>
      <div className={shared.dialog} {...dialogProps} onPaste={onPaste} onClick={(e) => e.stopPropagation()}>
        <div className={shared.head}>
          <h2 id={titleId}>Logo</h2>
          <button className={shared.close} onClick={onClose} aria-label="Close">
            <NexIcon name="close" />
          </button>
        </div>
        <div className={shared.body}>
          <p className={styles.lead}>
            The logo of the organisation this project is for. It goes on exports by itself, and beside the project’s name. One is
            enough; with two, each is used where it looks right.
          </p>
          <div className={styles.sides}>
            {(['light', 'dark'] as const).map((side) => {
              const mine = brand?.[side];
              const shown = hasPicture(brand);
              return (
                <section key={side} className={styles.side} data-side={side} aria-labelledby={`logo-${side}`} aria-busy={busy === side} {...dropOn(side)}>
                  <h3 id={`logo-${side}`}>{TITLE[side]}</h3>
                  <button
                    type="button"
                    className={`${styles.paper} ${side === 'light' ? styles.onLight : styles.onDark} ${mine ? '' : styles.none} ${over === side ? styles.over : ''}`}
                    disabled={readOnly}
                    aria-label={`${mine ? 'Replace' : 'Choose'} the logo ${TITLE[side].toLowerCase()}. ${about(brand, side)}`}
                    onClick={() => inputs[side].current?.click()}
                    data-testid={`logo-${side}`}
                  >
                    {busy === side ? 'Reading the picture…' : shown ? <LogoMark brand={brand} paper={PAPER[side]} side={240} decorative /> : 'Drop a picture here, paste it, or click to choose one'}
                  </button>
                  <p className={styles.about}>{about(brand, side)}</p>
                  <div className={styles.row}>
                    <button id={`logo-choose-${side}`} type="button" className={shared.btn} disabled={readOnly || busy !== null} onClick={() => inputs[side].current?.click()}>
                      {mine ? 'Replace…' : 'Choose a file…'}
                    </button>
                    {mine && (
                      <button type="button" className={shared.btn} disabled={readOnly || busy !== null} onClick={() => remove(side)}>
                        Remove
                      </button>
                    )}
                  </div>
                  <input
                    ref={inputs[side]}
                    type="file"
                    accept={ACCEPT}
                    hidden
                    aria-label={`Logo ${TITLE[side].toLowerCase()}`}
                    data-testid={`logo-file-${side}`}
                    onClick={emptyPicker}
                    onChange={(e) => void take(e.target.files?.[0] ?? null, side)}
                  />
                </section>
              );
            })}
          </div>
          <p className={styles.rights}>PNG, JPEG, WebP or SVG, up to 10 MB. Use a logo you have the right to use.</p>
          {error && (
            <p className={styles.bad} role="alert">
              {error}
            </p>
          )}
          {bad && <p className={styles.note}>A logo in this project is damaged. It stays in the file, and is not shown.</p>}
          {notes.map((n) => (
            <p key={n} className={styles.note} role="status">
              {n}
            </p>
          ))}
          <label className={styles.field}>
            Organisation (optional)
            <input
              value={name ?? brand?.organisation ?? ''}
              maxLength={MAX_ORGANISATION}
              readOnly={readOnly}
              autoComplete="organization"
              onChange={(e) => setName(e.target.value)}
              onBlur={saveName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') saveName();
                // Escape closes the window, and what was typed is kept.
                if (e.key === 'Escape') saveName();
              }}
            />
          </label>
          <div className={styles.more}>
            <label className={styles.check}>
              <input type="checkbox" checked={same} disabled={!brand && !kept} onChange={(e) => void keepForNew(e.target.checked)} />
              <span>
                Use for new projects
                <small>
                  {kept && !same
                    ? `New projects start with another logo${kept.organisation ? `, of ${kept.organisation}` : ''}. Tick to use this one instead.`
                    : 'Kept in this browser. Every project has a copy of its own.'}
                </small>
              </span>
            </label>
            <div className={styles.row}>
              <button type="button" className={shared.btn} disabled={readOnly} aria-expanded={others !== null} onClick={() => void showOthers()}>
                Use the logo of another project…
              </button>
              {kept && !same && (
                <button type="button" className={shared.btn} onClick={() => void keepForNew(false)}>
                  New projects without a logo
                </button>
              )}
            </div>
            {others && (
              <>
                <ul className={styles.others} aria-label="Other projects with a logo">
                  {others.map((o) => (
                    <li key={o.id}>
                      <button type="button" onClick={() => copyFrom(o.brand, o.name)}>
                        <span className={styles.card}>
                          <LogoMark brand={o.brand} paper={APP_PAPER[theme]} decorative />
                        </span>
                        <span className={styles.name}>{o.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <p className={styles.about}>
                  {others.length === 0 && 'No other project in this browser has a logo. '}
                  A project saved as a file works too.
                </p>
                <button type="button" className={shared.btn} onClick={() => projectInput.current?.click()}>
                  From a .nexmap file…
                </button>
              </>
            )}
            <input
              ref={projectInput}
              type="file"
              accept=".nexmap,.json,application/json"
              hidden
              aria-label="Project to take the logo from"
              data-testid="logo-project-file"
              onClick={emptyPicker}
              onChange={(e) => void fromFile(e.target.files?.[0])}
            />
          </div>
        </div>
        <div className={shared.foot}>
          <button className={`${shared.btn} ${shared.primary}`} onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
