import { webcrypto } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { WrongPasswordError, isProtected, makeLock, protectText, readProtected } from './vault';

beforeAll(() => {
  if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
});

const SECRET = JSON.stringify({ schemaVersion: 8, project: { name: 'Bank HQ — čšž 東京' }, ip: '10.1.2.3' });
const seal = async (password = 'correct horse') => protectText(SECRET, await makeLock(password));

describe('protected files', () => {
  it('opens with the password and with nothing else', async () => {
    const file = await seal();
    expect((await readProtected(file)('correct horse')).text).toBe(SECRET);
    await expect(readProtected(file)('correct horsf')).rejects.toBeInstanceOf(WrongPasswordError);
    await expect(readProtected(file)('')).rejects.toBeInstanceOf(WrongPasswordError);
  });

  it('shows nothing of the project, not even its name', async () => {
    const file = await seal();
    for (const word of ['Bank', '10.1.2.3', 'schemaVersion', 'correct']) expect(file).not.toContain(word);
  });

  it('two saves with one key share no nonce and no ciphertext', async () => {
    const lock = await makeLock('correct horse');
    const [a, b] = [JSON.parse(await protectText(SECRET, lock)), JSON.parse(await protectText(SECRET, lock))];
    expect(a.cipher.iv).not.toBe(b.cipher.iv);
    expect(a.data).not.toBe(b.data);
  });

  it('the key that comes back protects further saves, and cannot be read out', async () => {
    const { lock } = await readProtected(await seal())('correct horse');
    expect((await readProtected(await protectText('{"x":1}', lock))('correct horse')).text).toBe('{"x":1}');
    expect(lock.key.extractable).toBe(false);
  });

  it('refuses a file altered in any part', async () => {
    const e = JSON.parse(await seal());
    const flip = (s: string) => (s[5] === 'A' ? `${s.slice(0, 5)}B${s.slice(6)}` : `${s.slice(0, 5)}A${s.slice(6)}`);
    const altered = [
      { ...e, data: flip(e.data) },
      { ...e, cipher: { ...e.cipher, iv: flip(e.cipher.iv) } },
      { ...e, kdf: { ...e.kdf, salt: flip(e.kdf.salt) } },
      { ...e, kdf: { ...e.kdf, iterations: 100_000 } }, // a weaker key can't be talked into
    ];
    for (const file of altered) await expect(readProtected(JSON.stringify(file))('correct horse')).rejects.toBeInstanceOf(WrongPasswordError);
  });

  it('explains damage, a newer format, and settings meant to hang the tab', async () => {
    const e = JSON.parse(await seal());
    const damaged = [
      '{"format":"nexmap-protected",',
      { ...e, data: 7 },
      { ...e, cipher: { ...e.cipher, iv: 'AAAA' } },
      { ...e, kdf: { ...e.kdf, iterations: 1e12 } },
      { ...e, kdf: { ...e.kdf, iterations: 1 } },
      { ...e, kdf: null },
    ];
    for (const d of damaged) expect(() => readProtected(typeof d === 'string' ? d : JSON.stringify(d))).toThrow(/damaged/);
    expect(() => readProtected(JSON.stringify({ ...e, version: 2 }))).toThrow(/newer/);
  });

  it('accepts the same letters typed on another keyboard', async () => {
    const file = await seal('Zoë password'); // e + combining dots
    expect((await readProtected(file)('Zoë password')).text).toBe(SECRET);
  });

  it('tells protected files from ordinary ones', async () => {
    expect(isProtected(await seal())).toBe(true);
    expect(isProtected(SECRET)).toBe(false);
    expect(isProtected('{"project":{"name":"\\"format\\":\\"nexmap-protected\\""}}')).toBe(false);
  });
});
