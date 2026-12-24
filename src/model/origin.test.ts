import { webcrypto } from 'node:crypto';
import { createEmptyDocument, SCHEMA_VERSION } from './schema';
import { loadDocument, migrateDocument } from './migrate';
import { DESKTOP_FILE_MESSAGE, isDesktopFileText } from './origin';
import { redactDocument } from './redact';
import { sameDocument } from './sameDocument';
import { makeDraft } from '@/persistence/draft';
import { isProtected, makeLock, protectText, readProtected } from '@/persistence/vault';
import { readRulesFile, writeRulesFile } from '@/io/rulesFile';
import { packageTextFiles } from '@/io/export/zip';
import { parseTopologyJson } from '@/io/import/graphImport';
import { useProjectStore } from '@/store/projectStore';

const NOW = '2026-01-01T00:00:00.000Z';
const s = () => useProjectStore.getState();
/** A file as 0.6.2 wrote it: no mark. */
const unmarked = () => {
  const { madeWith: _, ...doc } = createEmptyDocument(NOW);
  return { ...doc, appVersion: '0.6.2' };
};
const desktop = (extra = {}) => JSON.stringify({ ...unmarked(), madeWith: 'nexmap-desktop', ...extra });

beforeAll(() => {
  if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
});

describe('what the web app writes is marked', () => {
  it('new, opened and older projects alike, whichever way they are written', () => {
    const old = loadDocument(JSON.stringify(unmarked()));
    if (!old.ok) throw new Error(old.message);
    expect(old.doc.madeWith).toBe('nexmap-web'); // a copy of an old version is written straight from this
    s().loadDoc(unmarked());
    const doc = s().getDocument(); // Save, the ZIP package, autosave and version history all start here
    expect(doc.madeWith).toBe('nexmap-web');
    expect(makeDraft(doc, 1, NOW).doc.madeWith).toBe('nexmap-web');
    expect(JSON.parse(packageTextFiles({ doc, projectName: 'x' })['project.nexmap']!).madeWith).toBe('nexmap-web');
    expect(redactDocument(doc, { hideHardware: false }, NOW).doc.madeWith).toBe('nexmap-web');
    expect(JSON.parse(writeRulesFile({ invariants: new Set(), customRules: [] }, 'x')).madeWith).toBe('nexmap-web');
  });

  it('a password envelope too, outside the encrypted part, and it still opens', async () => {
    const file = await protectText('{"a":1}', await makeLock('correct horse'));
    expect(JSON.parse(file).madeWith).toBe('nexmap-web');
    expect(isProtected(file)).toBe(true);
    expect((await readProtected(file)('correct horse')).text).toBe('{"a":1}');
  });

  it('without a new schema version', () => {
    expect(SCHEMA_VERSION).toBe(8);
  });
});

describe('unmarked files', () => {
  it('open as before, with no notice', () => {
    expect(loadDocument(JSON.stringify(unmarked()))).toMatchObject({ ok: true });
    expect(loadDocument(JSON.stringify(unmarked()))).not.toHaveProperty('warnings');
  });
  it('a protected one from before the mark opens too', async () => {
    const { madeWith: _, ...envelope } = JSON.parse(await protectText('{}', await makeLock('correct horse')));
    expect((await readProtected(JSON.stringify(envelope))('correct horse')).text).toBe('{}');
  });
  it('are the same design as their marked draft, so nobody is asked about it', () => {
    const file = unmarked();
    expect(sameDocument(file, { ...file, madeWith: 'nexmap-web' })).toBe(true);
  });
});

describe('desktop files are refused', () => {
  it('as a project, whatever else is in them', () => {
    const refusal = { ok: false, reason: 'desktop', message: DESKTOP_FILE_MESSAGE };
    expect(loadDocument(desktop())).toEqual(refusal);
    // Not "update NexMap", which would never help: its schema number is its own.
    expect(loadDocument(desktop({ schemaVersion: 99 }))).toEqual(refusal);
    expect(loadDocument(desktop({ schemaVersion: undefined, devices: null }))).toEqual(refusal);
    expect(migrateDocument(JSON.parse(desktop()))).toEqual(refusal);
  });

  it('behind a password: by the envelope before one is asked, and by what is inside after', async () => {
    const lock = await makeLock('correct horse');
    const sealed = await protectText(desktop(), lock);
    const { text } = await readProtected(sealed)('correct horse');
    expect(loadDocument(text)).toMatchObject({ ok: false, reason: 'desktop' });
    expect(readRulesFile(text)).toMatchObject({ ok: false, desktop: true });
    const envelope = JSON.stringify({ ...JSON.parse(sealed), madeWith: 'nexmap-desktop', version: 9 });
    expect(() => readProtected(envelope)).toThrow(DESKTOP_FILE_MESSAGE);
  });

  it('as rules and as an import', () => {
    expect(readRulesFile(desktop({ invariants: ['x'] }))).toEqual({ ok: false, error: DESKTOP_FILE_MESSAGE, desktop: true });
    expect(parseTopologyJson(desktop(), 'L')).toMatchObject({ devices: [], links: [], warnings: [DESKTOP_FILE_MESSAGE] });
    s().newProject(NOW);
    s().importRules(desktop({ invariants: ['x'] }), 'a.nexmap');
    expect(s().flash).toBe(DESKTOP_FILE_MESSAGE);
    expect(s().invariantsEnabled.size).toBe(0);
  });

  it('but not a file that only mentions the desktop app', () => {
    const web = { ...unmarked(), project: { ...unmarked().project, name: 'nexmap-desktop' } };
    expect(isDesktopFileText(JSON.stringify(web))).toBe(false);
    expect(loadDocument(JSON.stringify(web)).ok).toBe(true);
    expect(isDesktopFileText('name\nnexmap-desktop')).toBe(false);
    expect(isDesktopFileText(desktop())).toBe(true);
  });

  it('with the website’s address in the message', () => {
    expect(DESKTOP_FILE_MESSAGE).toContain('separate');
    expect(DESKTOP_FILE_MESSAGE).toMatch(/https:\/\/nexmap\.xyz\/$/);
  });
});
