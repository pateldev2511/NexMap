import type { Locator, Page } from '@playwright/test';

/**
 * Shared typing for the dev/e2e debug store hook exposed on `window.__nexmap`.
 * Loosely but non-`any` typed — just the methods the specs drive.
 */
export interface NexTestStore {
  addText(x: number, y: number): string;
  addDeviceAt(type: string, x: number, y: number): string;
  updateObject(id: string, before: unknown, after: unknown): void;
  getObject(id: string): { blocks: unknown[]; anchor?: unknown } & Record<string, unknown>;
  endEdit?(): void;
  select(ids: string[]): void;
  devicesAll(): { id: string }[];
  objectsAll(): { id: string; kind: string; rackScope?: string }[];
  annotateRack(rackId: string, side?: 'front' | 'rear'): number;
  newProject?(iso: string): void;
}

export interface NexWindow {
  __nexmap: { getState(): NexTestStore };
}

/**
 * Touch, in every engine. In Chromium the browser makes real touches from it (DevTools
 * protocol). Firefox and WebKit offer no way to put two fingers on a page, so there the page
 * gets the pointer events a browser would send: that tests NexMap in that engine, not the
 * engine's own touch handling.
 */
export interface TouchInput {
  send(
    method: 'Input.dispatchTouchEvent',
    params: { type: 'touchStart' | 'touchMove' | 'touchEnd'; touchPoints: { x: number; y: number; id?: number }[] },
  ): Promise<unknown>;
}

export async function touchInput(page: Page): Promise<TouchInput> {
  if (page.context().browser()?.browserType().name() === 'chromium') return page.context().newCDPSession(page);
  return {
    send: (_, { type, touchPoints }) =>
      page.evaluate(
        ({ type, points }) => {
          type Finger = { id: number; x: number; y: number; on: Element };
          const w = window as unknown as { __fingers?: Map<number, Finger>; __held?: Map<number, Element> };
          if (!w.__fingers) {
            w.__fingers = new Map();
            const held = (w.__held = new Map());
            // A browser refuses to capture a pointer it didn't make, so the page's captures are kept here.
            Element.prototype.setPointerCapture = function (id) {
              held.set(id, this);
            };
            Element.prototype.releasePointerCapture = (id) => void held.delete(id);
            Element.prototype.hasPointerCapture = function (id) {
              return held.get(id) === this;
            };
          }
          const fingers = w.__fingers;
          const held = w.__held!;
          const fire = (name: string, f: Finger, to: Element) =>
            to.dispatchEvent(
              new PointerEvent(name, {
                bubbles: true, cancelable: true, composed: true, pointerId: f.id, pointerType: 'touch', isPrimary: f.id === 1000,
                clientX: f.x, clientY: f.y, button: name === 'pointermove' ? -1 : 0, buttons: name === 'pointerup' ? 0 : 1,
              }),
            );
          const now = new Map(points.map((p, i) => [1000 + (p.id ?? i), p]));
          if (type === 'touchEnd' || type === 'touchStart')
            for (const [id, f] of [...fingers]) {
              if (now.has(id)) continue;
              fire('pointerup', f, held.get(id) ?? f.on);
              const was = held.get(id);
              held.delete(id);
              if (was) fire('lostpointercapture', f, was);
              fingers.delete(id);
            }
          for (const [id, p] of now) {
            const f = fingers.get(id);
            if (!f) {
              const on = document.elementFromPoint(p.x, p.y) ?? document.body;
              const made = { id, x: p.x, y: p.y, on };
              fingers.set(id, made);
              fire('pointerdown', made, on);
            } else if (f.x !== p.x || f.y !== p.y) {
              Object.assign(f, { x: p.x, y: p.y });
              fire('pointermove', f, held.get(id) ?? f.on);
            }
          }
        },
        { type, points: touchPoints },
      ),
  };
}

/** Let the page write to the clipboard, as Chrome does for the tab in front. Only its headless build asks. */
export async function allowClipboard(page: Page): Promise<void> {
  const context = page.context();
  if (context.browser()?.browserType().name() === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
}

/** Put text on the system clipboard, as if it was copied in another program. */
export async function copyElsewhere(page: Page, text: string): Promise<void> {
  const other = await page.context().newPage();
  await other.setContent('<textarea autofocus></textarea>');
  await other.locator('textarea').fill(text);
  await other.locator('textarea').press('ControlOrMeta+a');
  await other.locator('textarea').press('ControlOrMeta+c');
  await other.close();
  await page.bringToFront();
}

/** What another program would get from the clipboard. */
export async function pasteElsewhere(page: Page): Promise<string> {
  const other = await page.context().newPage();
  await other.setContent('<textarea autofocus></textarea>');
  await other.locator('textarea').press('ControlOrMeta+v');
  const text = await other.locator('textarea').inputValue();
  await other.close();
  await page.bringToFront();
  return text;
}

/** Where something is on the page. Playwright's own answer is wrong for SVG text in WebKit. */
export const boxOf = (at: Locator) =>
  at.evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return { x, y, width, height };
  });

/**
 * A tour never begins by itself in a browser that a program drives (src/tour/tour.ts). For the
 * tests of that, this one says it is a person's.
 */
export const asAPerson = (page: Page) => page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
