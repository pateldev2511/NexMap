/** Opens the browser's print window on label pages, from a hidden frame of our own. */
import type { LabelPage } from './labelLayout';
import { printParts } from './labelRender';

export function printPages(pages: readonly LabelPage[], title: string): void {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(frame);
  const win = frame.contentWindow;
  const doc = frame.contentDocument;
  if (!win || !doc) {
    frame.remove();
    throw new Error('the browser would not open a print window');
  }
  const { css, body } = printParts(pages);
  const style = doc.createElement('style');
  style.textContent = css;
  doc.head.appendChild(style);
  doc.title = title;
  doc.body.innerHTML = body; // our own SVG: every name in it is escaped by labelRender
  let gone = false;
  const done = () => {
    if (gone) return;
    gone = true;
    // After the event, so the browser is finished with the frame it is printing.
    setTimeout(() => frame.remove(), 0);
  };
  win.addEventListener('afterprint', done);
  win.focus();
  win.print();
}
