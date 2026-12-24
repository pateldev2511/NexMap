/**
 * Password-protected `.nexmap` files, made and opened entirely in the browser (WebCrypto).
 *
 * The file is a small JSON envelope around the ordinary project text: AES-256-GCM under a key
 * stretched from the password with PBKDF2-SHA-256. GCM also authenticates, so a changed or
 * truncated file is refused rather than opened wrong, and the envelope's own settings are part
 * of what is authenticated. The password is never stored or logged; while a project is open
 * only a key the page cannot read back is held, so Save needn't ask again.
 *
 * There is no recovery: a lost password means a lost file, and the UI says so.
 */

import { DESKTOP_FILE_MESSAGE, isDesktopFile, MADE_WITH } from '@/model/origin';

const MARK = 'nexmap-protected';
const VERSION = 1;
/** OWASP's 2023 floor for PBKDF2-HMAC-SHA-256. */
export const ITERATIONS = 600_000;
/** What a file may ask for. Below is a weakened file; far above is one made to hang the tab. */
const MIN_ITERATIONS = 100_000;
const MAX_ITERATIONS = 5_000_000;
export const MIN_PASSWORD = 8;

/** A key ready to protect further saves of the same project. */
export interface Lock {
  key: CryptoKey;
  salt: Uint8Array;
  iterations: number;
}

interface Envelope {
  format: typeof MARK;
  version: number;
  /** Outside the encrypted part, so the other app's file is refused before a password is asked. */
  madeWith?: string;
  kdf: { name: 'PBKDF2-SHA-256'; iterations: number; salt: string };
  cipher: { name: 'AES-256-GCM'; iv: string };
  data: string;
}

export class WrongPasswordError extends Error {
  constructor() {
    super('That password does not open this file.');
    this.name = 'WrongPasswordError';
  }
}

/** Browsers only offer WebCrypto on https and localhost. */
export const canProtect = (): boolean => typeof crypto !== 'undefined' && !!crypto.subtle;

function toBase64(bytes: Uint8Array): string {
  let s = '';
  // In pieces: a call can't take a whole project's bytes as arguments.
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(text: unknown): Uint8Array<ArrayBuffer> | null {
  if (typeof text !== 'string') return null;
  try {
    const s = atob(text);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** Same letters, same password, however the keyboard composed them. */
const passwordBytes = (password: string) => new TextEncoder().encode(password.normalize('NFKC'));

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const raw = await crypto.subtle.importKey('raw', passwordBytes(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    raw,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** The envelope's settings, bound into the authentication tag. */
const context = (version: number, iterations: number, salt: string) =>
  new TextEncoder().encode(`${MARK}|${version}|PBKDF2-SHA-256|${iterations}|${salt}|AES-256-GCM`);

export async function makeLock(password: string): Promise<Lock> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { key: await deriveKey(password, salt, ITERATIONS), salt, iterations: ITERATIONS };
}

export async function protectText(text: string, lock: Lock): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12)); // fresh for every save
  const salt = toBase64(lock.salt);
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: context(VERSION, lock.iterations, salt) },
    lock.key,
    new TextEncoder().encode(text),
  );
  const envelope: Envelope = {
    format: MARK,
    version: VERSION,
    madeWith: MADE_WITH,
    kdf: { name: 'PBKDF2-SHA-256', iterations: lock.iterations, salt },
    cipher: { name: 'AES-256-GCM', iv: toBase64(iv) },
    data: toBase64(new Uint8Array(data)),
  };
  return JSON.stringify(envelope, null, 2);
}

/** Cheap: an ordinary project, however large, is ruled out by its first characters. */
export function isProtected(text: string): boolean {
  return new RegExp(`^\\s*\\{\\s*"format"\\s*:\\s*"${MARK}"`).test(text.slice(0, 200));
}

export type Unlocker = (password: string) => Promise<{ text: string; lock: Lock }>;

/**
 * Check a protected file's envelope. Throws, in words for the user, when it is damaged, from
 * a newer version or the desktop app's; otherwise returns what tries a password (WrongPasswordError when it's wrong).
 */
export function readProtected(text: string): Unlocker {
  let e: Partial<Envelope> | null;
  try {
    e = JSON.parse(text) as Partial<Envelope>;
  } catch {
    throw new Error('This protected file is damaged and could not be read.');
  }
  if (isDesktopFile(e)) throw new Error(DESKTOP_FILE_MESSAGE);
  if (e?.format === MARK && typeof e.version === 'number' && e.version > VERSION)
    throw new Error('This file was protected by a newer NexMap. Update NexMap to open it.');
  const salt = fromBase64(e?.kdf?.salt);
  const iv = fromBase64(e?.cipher?.iv);
  const data = fromBase64(e?.data);
  const iterations = e?.kdf?.iterations;
  if (
    e?.version !== VERSION ||
    e.kdf?.name !== 'PBKDF2-SHA-256' ||
    e.cipher?.name !== 'AES-256-GCM' ||
    !salt || salt.length < 16 || salt.length > 64 ||
    !iv || iv.length !== 12 ||
    !data || data.length < 16 ||
    typeof iterations !== 'number' || !Number.isInteger(iterations) ||
    iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS
  )
    throw new Error('This protected file is damaged and could not be read.');
  const bound = context(VERSION, iterations, e.kdf.salt!);
  return async (password) => {
    const key = await deriveKey(password, salt, iterations);
    let plain: ArrayBuffer;
    try {
      plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: bound }, key, data);
    } catch {
      throw new WrongPasswordError(); // or the file was altered: the two can't be told apart
    }
    return { text: new TextDecoder().decode(plain), lock: { key, salt, iterations } };
  };
}
