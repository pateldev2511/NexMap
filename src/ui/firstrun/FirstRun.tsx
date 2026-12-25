import { emptyPicker } from '@/lib/emptyPicker';
import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import { NexMapLogo } from '@/ui/deck/NexMapLogo';
import { NexIcon } from '@/ui/icons/NexIcon';
import { useModalDialog } from '@/ui/dialogs/useModalDialog';
import { TEMPLATES, CATEGORY_LABEL, type TemplateCategory } from '@/model/templates';
import { RACK_TIERS, TIER_LABEL, templatesByTier } from '@/rack/rackTemplates';
import { FLOOR_PRESETS, WALL_PRESETS } from '@/rack/rackTypes';
import type { ProjectKind, ProjectStart } from './projectStart';
import styles from './FirstRun.module.css';

/**
 * The start screen belongs to an untouched project. `docRevision` is bumped by every
 * model write (NexText, paste, import, any edit) and reset to 0 only when a document
 * is loaded or a new one starts — so the gallery goes away the moment the project
 * stops being untouched, by any route, without each route having to say so.
 * Boot-time validation does not write the model, so a fresh start stays at 0.
 */
export function shouldShowFirstRun(s: {
  done: boolean;
  docRevision: number;
  recoverable: boolean;
  mode: 'network' | 'rack' | null;
}): boolean {
  return !s.done && s.docRevision === 0 && !s.recoverable && s.mode === 'network';
}

const SECTION_ORDER: TemplateCategory[] = ['general', 'home', 'enterprise'];

const KINDS: { kind: ProjectKind; label: string; hint: string; icon: 'connect' | 'rack' | 'fabric' }[] = [
  { kind: 'network', label: 'Network diagram', hint: 'What connects to what', icon: 'connect' },
  { kind: 'rack', label: 'Racks', hint: 'What goes where in a cabinet', icon: 'rack' },
  { kind: 'both', label: 'Both', hint: 'The racks, and the network in them', icon: 'fabric' },
];

const TAGLINE: Record<ProjectKind, string> = {
  network: 'Start from an empty canvas or a ready-made network. You can add racks at any time.',
  rack: 'Start from an empty rack or a ready-made one. You can add a network diagram at any time.',
  both: 'One project with racks and a diagram of the network gear in them.',
};

/**
 * What to start with: a network diagram, racks, or both, each with its own starting points.
 * Two uses. On a fresh start it is the cure for "four empty regions greet a new user"
 * (design review DA-DES-1.3), and closing it keeps the empty project. From New it asks
 * before anything is replaced, and closing it changes nothing.
 */
export function FirstRun({
  initial = 'network',
  replacing = false,
  onStart,
  onClose,
  onOpenFile,
}: {
  initial?: ProjectKind;
  /** A project is open: closing keeps it. */
  replacing?: boolean;
  onStart: (start: ProjectStart) => void;
  onClose: () => void;
  onOpenFile: (file: File) => void;
}) {
  const [what, setWhat] = useState<ProjectKind>(initial);
  const fileRef = useRef<HTMLInputElement>(null);
  const kindRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const card = (key: string, title: string, text: string, start: ProjectStart) => (
    <button key={key} className={styles.template} onClick={() => onStart(start)}>
      <strong>{title}</strong>
      <span>{text}</span>
    </button>
  );
  const section = (title: string, cards: React.ReactNode[]) =>
    cards.length > 0 && (
      <section key={title} className={styles.section}>
        <div className={styles.sectionTitle}>{title}</div>
        <div className={styles.grid}>{cards}</div>
      </section>
    );

  const Card = replacing ? ModalCard : StartCard;
  return (
    <div className={styles.overlay}>
      <Card onClose={onClose}>
        <div className={styles.head}>
          <NexMapLogo size={30} />
          <span className={styles.kicker}>NEW PROJECT</span>
          <button
            type="button"
            className={styles.close}
            onClick={onClose}
            aria-label={replacing ? 'Close and keep the open project' : 'Close and start with a blank project'}
            title={replacing ? 'Cancel (Esc)' : 'Blank project (Esc)'}
          >
            ✕
          </button>
        </div>

        <div className={styles.kinds} role="radiogroup" aria-label="What do you want to design?">
          {KINDS.map((k, i) => (
            <button
              key={k.kind}
              ref={(el) => {
                kindRefs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={what === k.kind}
              tabIndex={what === k.kind ? 0 : -1}
              className={styles.kind}
              onClick={() => setWhat(k.kind)}
              onKeyDown={(e) => {
                const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
                if (!step) return;
                e.preventDefault();
                const at = (i + step + KINDS.length) % KINDS.length;
                setWhat(KINDS[at]!.kind);
                kindRefs.current[at]?.focus();
              }}
            >
              <NexIcon name={k.icon} />
              <strong>{k.label}</strong>
              <span>{k.hint}</span>
            </button>
          ))}
        </div>
        <p className={styles.tagline}>{TAGLINE[what]}</p>

        <div className={styles.templates} key={what}>
          {what === 'network'
            ? SECTION_ORDER.map((cat) =>
                section(
                  CATEGORY_LABEL[cat],
                  TEMPLATES.filter((t) => t.category === cat).map((t) =>
                    card(t.key, t.name, t.description, { what, template: t.key }),
                  ),
                ),
              )
            : [
                section(
                  what === 'both' ? 'An empty rack on the floor, and an empty diagram' : 'An empty rack on the floor',
                  FLOOR_PRESETS.map((p) => card(p.id, p.label, p.hint, { what, size: p.id })),
                ),
                section(
                  what === 'both' ? 'An empty rack on a wall, and an empty diagram' : 'An empty rack on a wall',
                  WALL_PRESETS.map((p) => card(p.id, p.label, p.hint, { what, size: p.id })),
                ),
                ...RACK_TIERS.map((tier) =>
                  section(
                    `Ready-made · ${TIER_LABEL[tier]}`,
                    templatesByTier(tier).map((t) => card(t.id, t.label, t.hint, { what, template: t.id })),
                  ),
                ),
              ]}
        </div>

        <div className={styles.row}>
          <button className={styles.openBtn} onClick={() => fileRef.current?.click()}>
            Open .nexmap…
          </button>
          <span className={styles.localNote}>Your data stays on this device.</span>
          <input
            ref={fileRef}
            type="file"
            accept=".nexmap,.json,application/json"
            style={{ display: 'none' }}
            onClick={emptyPicker}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onOpenFile(file);
            }}
          />
        </div>
      </Card>
    </div>
  );
}

const cardProps = { className: styles.card, 'aria-label': 'Start a new project' };
interface CardProps {
  onClose: () => void;
  children: ReactNode;
}

/** Over an open project: a modal, so that no key reaches the design behind it. */
function ModalCard({ onClose, children }: CardProps) {
  const { dialogProps } = useModalDialog(onClose);
  return (
    <div {...(dialogProps as HTMLAttributes<HTMLDivElement>)} {...cardProps} aria-labelledby={undefined}>
      {children}
    </div>
  );
}

/** Over an empty project there is nothing to protect: menus and shortcuts go on working. */
function StartCard({ onClose, children }: CardProps) {
  const ref = useRef<HTMLDivElement>(null);
  // Take focus so Escape works straight away (the canvas behind is not interactive).
  useEffect(() => ref.current?.focus(), []);
  return (
    <div
      ref={ref}
      {...cardProps}
      role="dialog"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onClose();
      }}
    >
      {children}
    </div>
  );
}
