import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('device artwork carries no filter at rest: with 400 devices it cut zooming from 49 to 11 fps', () => {
  const css = readFileSync('src/canvas/Canvas.module.css', 'utf8');
  const rest = /^\.sprite \{([^}]*)\}/m.exec(css)![1]!;
  expect(rest).not.toContain('filter');
});
