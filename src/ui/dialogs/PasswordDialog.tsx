import { useId, useState } from 'react';
import { NexIcon } from '@/ui/icons/NexIcon';
import { usePasswordPrompt, type PasswordRequest } from '@/persistence/passwordPrompt';
import { MIN_PASSWORD, WrongPasswordError } from '@/persistence/vault';
import { useModalDialog } from './useModalDialog';
import shared from './ImportDialog.module.css';
import styles from './PasswordDialog.module.css';

/** Easy to read out and type: no 0/O, 1/l/I. 20 characters from 54 is about 115 bits. */
export function suggestPassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const limit = 256 - (256 % letters.length); // no letter likelier than another
  let out = '';
  while (out.length < 20) {
    for (const b of crypto.getRandomValues(new Uint8Array(32)))
      if (b < limit && out.length < 20) out += letters[b % letters.length];
  }
  return out.replace(/(.{5})(?=.)/g, '$1-');
}

/** Mounted once by App: answers whoever needs a password. */
export function PasswordPrompt() {
  const request = usePasswordPrompt((s) => s.request);
  // Keyed by request, so nothing typed for one file is left in the box for the next.
  return request ? <PasswordDialog key={key(request)} request={request} /> : null;
}
const keys = new WeakMap<PasswordRequest, number>();
let count = 0;
const key = (r: PasswordRequest) => keys.get(r) ?? (keys.set(r, ++count), count);

function PasswordDialog({ request }: { request: PasswordRequest }) {
  const { titleId, dialogProps } = useModalDialog(request.cancel);
  const fieldId = useId();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setting = request.kind === 'set';
  const short = password.length < MIN_PASSWORD;
  const ready = setting ? !short && password === again : password !== '';
  const type = shown ? 'text' : 'password';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      await request.submit(password);
    } catch (err) {
      setError(
        err instanceof WrongPasswordError
          ? 'That password doesn’t open this file. Try again.'
          : 'Something went wrong. Try again.',
      );
      setBusy(false);
    }
  }

  return (
    <div className={`${shared.overlay} ${styles.overlay}`}>
      <div className={`${shared.dialog} ${styles.dialog}`} {...dialogProps}>
        <form className={styles.form} onSubmit={(e) => void submit(e)}>
          <div className={shared.head}>
            <h2 id={titleId}>
              {setting ? 'Protect with a password' : 'This file needs a password'}
            </h2>
            <button
              type="button"
              className={shared.close}
              onClick={request.cancel}
              aria-label="Close"
            >
              <NexIcon name="close" />
            </button>
          </div>
          <div className={shared.body}>
            <p className={styles.lead}>
              {setting
                ? (request.reason ??
                  'The saved .nexmap file is encrypted on this computer. Nobody can open it without the password.')
                : request.fileName
                  ? `“${request.fileName}” is encrypted. It is unlocked here, in your browser.`
                  : 'The file is encrypted. It is unlocked here, in your browser.'}
            </p>
            <div className={styles.field}>
              <label htmlFor={fieldId}>Password</label>
              <span className={styles.row}>
                <input
                  id={fieldId}
                  type={type}
                  value={password}
                  autoFocus
                  spellCheck={false}
                  autoCapitalize="off"
                  autoComplete={setting ? 'new-password' : 'current-password'}
                  aria-invalid={!!error}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                  }}
                />
                <button
                  type="button"
                  className={shared.btn}
                  aria-pressed={shown}
                  onClick={() => setShown(!shown)}
                >
                  {shown ? 'Hide' : 'Show'}
                </button>
              </span>
            </div>
            {setting && (
              <>
                <label className={styles.field}>
                  Password again
                  <input
                    type={type}
                    value={again}
                    spellCheck={false}
                    autoCapitalize="off"
                    autoComplete="new-password"
                    onChange={(e) => setAgain(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className={styles.suggest}
                  onClick={() => {
                    const made = suggestPassword();
                    setPassword(made);
                    setAgain(made);
                    setShown(true);
                  }}
                >
                  Suggest a strong one
                </button>
                <p className={styles.note} role="status">
                  {password && short
                    ? `Use at least ${MIN_PASSWORD} characters.`
                    : again && password !== again
                      ? 'The two don’t match yet.'
                      : ''}
                </p>
                <p className={styles.warn}>
                  <NexIcon name="warning" size={14} />
                  <span>
                    Keep it somewhere safe: without it the file can’t be opened by anyone,
                    NexMap included. Pictures and documents you export, and this browser’s
                    own autosave, are not encrypted.
                  </span>
                </p>
              </>
            )}
            {error && (
              <p className={styles.error} role="alert">
                {error}
              </p>
            )}
          </div>
          <div className={shared.foot}>
            <button type="button" className={shared.btn} onClick={request.cancel}>
              Cancel
            </button>
            <button
              type="submit"
              className={`${shared.btn} ${shared.primary}`}
              disabled={!ready || busy}
            >
              {busy
                ? setting
                  ? 'Protecting…'
                  : 'Unlocking…'
                : setting
                  ? 'Protect'
                  : 'Unlock'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
