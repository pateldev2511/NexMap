import { test } from '@playwright/test';
import { cpSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

/**
 * A stand-in for the production host (Cloudflare Workers static assets) serving a
 * private copy of a real build, so a test can deploy a new build, break a
 * file or take the host down without touching the shared build. It answers an unknown
 * path with index.html and status 200, as production did until late 2026 and many hosts
 * still do: exactly the response the service worker must never cache as a script.
 * Every spec runs twice, for the app at `/` and at `/app/` (playwright.preview.config.ts).
 */
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webm': 'video/webm',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

export interface Host {
  /** Where the app is, ending in a slash. */
  url: string;
  /** The folder being served, as the site's root. */
  root: string;
  /** The folder the app is in: `/` or `/app/`. */
  base: string;
  /** Answer this path with a 500 until cleared. */
  fail(path: string | null): void;
  /**
   * Mid-deploy: answer the next `times` requests for the main bundle with the page's HTML,
   * cacheable for a year like everything under /assets/. Returns a request counter.
   */
  notYet(times: number): () => number;
  /** Ship a new build: renames the main bundle and rewrites the page and worker. */
  deploy(): { oldBundle: string; newBundle: string };
  /** Take the host down (connections refused), or bring it back on the same port. */
  stop(): Promise<void>;
  start(): Promise<void>;
  dispose(): Promise<void>;
}

/** The script the page itself loads (none once a spec serves something else). Other chunks may be called index-… too. */
function mainBundle(app: string): string | undefined {
  const page = join(app, 'index.html');
  if (!existsSync(page)) return undefined;
  return /src="\/(?:app\/)?assets\/(index-[^"]+\.js)"/.exec(readFileSync(page, 'utf8'))?.[1];
}

/** `spa: false` answers an unknown path with a 404, as nexmap.xyz does now. */
export async function startHost({ spa = true } = {}): Promise<Host> {
  const base = (test.info().project.metadata as { base?: string }).base ?? '/';
  const root = mkdtempSync(join(tmpdir(), 'nexmap-host-'));
  const app = join(root, base);
  cpSync(base === '/' ? 'dist' : 'dist-app', app, { recursive: true });
  let failing: string | null = null;
  let early = 0;
  let asked = 0;
  let server: Server | null = null;
  const sockets = new Set<Socket>();
  let port = 0;

  const listen = () =>
    new Promise<void>((resolve) => {
      server = createServer((req, res) => {
        const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
        if (path === failing) {
          res.writeHead(500).end('boom');
          return;
        }
        if (path === `${base}assets/${mainBundle(app)}`) {
          asked++;
          if (early > 0) {
            early--;
            res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'public, max-age=31536000, immutable' });
            res.end('<!doctype html><title>not a script</title>');
            return;
          }
        }
        let file = join(root, path.endsWith('/') ? `${path}index.html` : path);
        let body: Buffer;
        try {
          body = readFileSync(file);
        } catch {
          if (!spa) {
            res.writeHead(404, { 'content-type': 'text/html' }).end('<!doctype html><title>Not found</title>');
            return;
          }
          file = join(app, 'index.html');
          body = readFileSync(file);
        }
        res.writeHead(200, {
          'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
          'cache-control': 'no-cache',
        });
        res.end(body);
      });
      server.on('connection', (s) => {
        sockets.add(s);
        s.on('close', () => sockets.delete(s));
      });
      server.listen(port, '127.0.0.1', () => {
        port = (server!.address() as AddressInfo).port;
        resolve();
      });
    });

  const stop = () =>
    new Promise<void>((resolve) => {
      if (!server) return resolve();
      for (const s of sockets) s.destroy();
      server.close(() => resolve());
      server = null;
    });

  await listen();
  return {
    url: `http://localhost:${port}${base}`,
    root,
    base,
    fail: (p) => (failing = p),
    notYet(times) {
      early = times;
      asked = 0;
      return () => asked;
    },
    deploy() {
      const assets = join(app, 'assets');
      const oldBundle = mainBundle(app)!;
      const newBundle = oldBundle.replace(/^index-/, 'index-next');
      renameSync(join(assets, oldBundle), join(assets, newBundle));
      for (const f of ['index.html', 'sw.js']) {
        const p = join(app, f);
        writeFileSync(p, readFileSync(p, 'utf8').replaceAll(oldBundle, newBundle));
      }
      return { oldBundle: `${base}assets/${oldBundle}`, newBundle: `${base}assets/${newBundle}` };
    },
    stop,
    start: listen,
    async dispose() {
      await stop();
      rmSync(root, { recursive: true, force: true });
    },
  };
}
