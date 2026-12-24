import { useRef, useEffect, useState } from 'react';
import { sanitizeHtml } from '@/lib/sanitizeHtml';
import styles from './RichTextEditor.module.css';

/**
 * Small WYSIWYG editor for a component's rich-text description. contentEditable +
 * document.execCommand (deprecated but universal, zero dependencies). Every change is
 * sanitized before it leaves the editor, and the incoming value is sanitized before it's
 * shown — the stored HTML is untrusted (it round-trips through the .nexmap file).
 *
 * Toolbar: Bold / Italic / Underline / Strikethrough / bullet + numbered lists.
 */
const COMMANDS: { cmd: string; label: string; title: string; style?: React.CSSProperties }[] = [
  { cmd: 'bold', label: 'B', title: 'Bold', style: { fontWeight: 700 } },
  { cmd: 'italic', label: 'I', title: 'Italic', style: { fontStyle: 'italic' } },
  { cmd: 'underline', label: 'U', title: 'Underline', style: { textDecoration: 'underline' } },
  { cmd: 'strikeThrough', label: 'S', title: 'Strikethrough', style: { textDecoration: 'line-through' } },
  { cmd: 'insertUnorderedList', label: '• List', title: 'Bullet list' },
  { cmd: 'insertOrderedList', label: '1. List', title: 'Numbered list' },
];

export function RichTextEditor({
  value,
  onChange,
  onCommit,
}: {
  value: string;
  onChange: (html: string) => void;
  onCommit: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  // execCommand is deprecated; if a browser drops it, say so instead of doing nothing.
  const canFormat = typeof document.execCommand === 'function';

  // Sync external value in (e.g. selecting a different device) without clobbering the
  // caret mid-type: only write innerHTML when the editor isn't the focused element.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const clean = sanitizeHtml(value);
    if (document.activeElement !== el && el.innerHTML !== clean) el.innerHTML = clean;
  }, [value]);

  const emit = () => {
    const el = ref.current;
    if (el) onChange(sanitizeHtml(el.innerHTML));
  };

  const onToolbarKey = (e: React.KeyboardEvent) => {
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(e.key)) return;
    const n = COMMANDS.length;
    const next =
      e.key === 'Home' ? 0
      : e.key === 'End' ? n - 1
      : (active + (e.key === 'ArrowRight' ? 1 : -1) + n) % n;
    e.preventDefault();
    // The arrow belongs to the toolbar: keep it from the editor's own key handling,
    // which would otherwise nudge the selected device.
    e.stopPropagation();
    setActive(next);
    toolbarRef.current?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
  };

  const exec = (cmd: string) => {
    if (!canFormat) return;
    // execCommand acts on the current selection inside the focused editor.
    document.execCommand(cmd, false);
    ref.current?.focus();
    emit();
  };

  return (
    <div className={styles.editor}>
      <div
        ref={toolbarRef}
        className={styles.toolbar}
        role="toolbar"
        aria-label="Text formatting"
        onKeyDown={onToolbarKey}
      >
        {COMMANDS.map((c, i) => (
          <button
            key={c.cmd}
            type="button"
            tabIndex={i === active ? 0 : -1}
            disabled={!canFormat}
            onFocus={() => setActive(i)}
            title={canFormat ? c.title : `${c.title} is unavailable: this browser has no rich-text editing support`}
            aria-label={c.title}
            style={c.style}
            // preventDefault keeps the selection in the editor when the button is clicked
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec(c.cmd)}
          >
            {c.label}
          </button>
        ))}
      </div>
      <div
        ref={ref}
        className={styles.surface}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Component description"
        onInput={emit}
        onBlur={onCommit}
      />
    </div>
  );
}
