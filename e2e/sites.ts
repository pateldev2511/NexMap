import './appVersion';
import type { Page } from '@playwright/test';
import { tenSites } from '../src/model/__fixtures__/tenSites';
import type { NexMapDocument } from '../src/model/types';

/** The parts of the app's store that the tests about sites, roles and handoffs read. */
export interface SitesStore {
  loadDoc(doc: NexMapDocument): void;
  getDocument(): NexMapDocument;
  devicesAll(): NexMapDocument['devices'];
  linksAll(): NexMapDocument['links'];
  objectsAll(): NexMapDocument['objects'];
  isShown(id: string): boolean;
  select(ids: string[]): void;
  selection: Set<string>;
  openedSite: { key: string; name: string } | null;
}
export type SitesWindow = { __nexmap: { getState(): SitesStore } };

/** The network designer with the ten-site network open, past every start screen. */
export async function openTenSites(page: Page, change?: (doc: NexMapDocument) => void): Promise<NexMapDocument> {
  const doc = tenSites();
  change?.(doc);
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Blank project/ }).click();
  await page.locator('[data-canvas-surface]').waitFor({ timeout: 30_000 });
  await page.evaluate((d) => (window as unknown as SitesWindow).__nexmap.getState().loadDoc(d), doc);
  await page.locator('g[data-id][role="button"]').first().waitFor();
  return doc;
}
