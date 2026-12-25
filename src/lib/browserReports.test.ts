// @vitest-environment node
import { readFileSync } from 'node:fs';
import type { PlaywrightTestConfig } from '@playwright/test';

/**
 * When a browser test fails on a build machine, its report and traces are what there is to go
 * by. The workflow uploads folders by name, so a name that no test run writes to uploads nothing.
 */
const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
/** The paths of an upload step, by the start of the job it is in. */
const uploads = (job: string) => {
  const text = workflow.slice(workflow.indexOf(`\n  ${job}:`));
  const list = /upload-artifact@[\s\S]*?path: \|\n((?: {12}\S+\n)+)/.exec(text)![1]!;
  return list.trim().split(/\s+/).map((p) => p.replace(/\/$/, ''));
};

describe('reports of the browser tests', () => {
  const configs = async () => {
    vi.resetModules();
    vi.stubEnv('CI', 'true');
    const [main, preview, browsers] = await Promise.all([
      import('../../playwright.config'), import('../../playwright.preview.config'), import('../../playwright.browsers.config'),
    ]);
    vi.unstubAllEnvs();
    return { main: main.default, preview: preview.default, browsers: browsers.default } as Record<string, PlaywrightTestConfig>;
  };
  const report = (c: PlaywrightTestConfig) => {
    const html = (c.reporter as unknown as [string, { outputFolder?: string }?][]).find(([name]) => name === 'html');
    return html && (html[1]?.outputFolder ?? 'playwright-report');
  };

  it('every run on a build machine writes a report and traces where the workflow looks', async () => {
    const { main, preview, browsers } = await configs();
    for (const [job, runs] of [['e2e', [main!, preview!]], ['browsers', [browsers!, preview!]]] as const) {
      const paths = uploads(job);
      for (const c of runs) {
        expect(paths, job).toContain(report(c));
        expect(paths, job).toContain(c.outputDir ?? 'test-results');
        expect(c.use!.trace).toBe('retain-on-failure');
      }
    }
  });
});
