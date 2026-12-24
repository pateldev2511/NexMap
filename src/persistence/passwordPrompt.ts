/**
 * Asking for a password. Any code that meets a protected file calls `unlock`; the one dialog
 * that answers is mounted by App. A wrong password is handled inside the dialog, so callers
 * get the opened text or, when the user gives up, null.
 */
import { create } from 'zustand';
import { canProtect, isProtected, makeLock, readProtected, type Lock } from './vault';

export type PasswordRequest =
  | { kind: 'open'; fileName: string | null; submit: (password: string) => Promise<void>; cancel: () => void }
  | { kind: 'set'; reason?: string; submit: (password: string) => Promise<void>; cancel: () => void };

export const usePasswordPrompt = create<{ request: PasswordRequest | null }>(() => ({ request: null }));

/**
 * The open project's lock, for the few places other than Save that write its file (a copy of
 * an old version, the ZIP package). 'ask' = it had one that must be chosen again.
 */
export const activeLock: { current: Lock | 'ask' | null } = { current: null };

export async function lockForCopy(): Promise<{ lock: Lock | null } | null> {
  if (activeLock.current !== 'ask') return { lock: activeLock.current };
  const lock = await askNewLock('This project had a password. Choose one for this copy.');
  return lock && { lock };
}

const show = (request: PasswordRequest | null) => {
  usePasswordPrompt.getState().request?.cancel(); // one at a time
  usePasswordPrompt.setState({ request });
};
const done = () => usePasswordPrompt.setState({ request: null });

export interface Unlocked {
  text: string;
  /** Set when the file was protected: saving it again keeps it so. */
  lock?: Lock;
}

/** The project text inside a file, asking for its password if it has one. Throws on a damaged one. */
export async function unlock(text: string, fileName: string | null): Promise<Unlocked | null> {
  if (!isProtected(text)) return { text };
  if (!canProtect()) throw new Error('This file is password-protected, which this browser can only open over a secure (https) connection.');
  const open = readProtected(text);
  return new Promise((resolve) => {
    show({
      kind: 'open',
      fileName,
      submit: async (password) => {
        const opened = await open(password); // throws WrongPasswordError: the dialog stays
        done();
        resolve(opened);
      },
      cancel: () => {
        done();
        resolve(null);
      },
    });
  });
}

/** Choose a new password. Null when the user gives up. */
export function askNewLock(reason?: string): Promise<Lock | null> {
  return new Promise((resolve) => {
    show({
      kind: 'set',
      reason,
      submit: async (password) => {
        const lock = await makeLock(password);
        done();
        resolve(lock);
      },
      cancel: () => {
        done();
        resolve(null);
      },
    });
  });
}
