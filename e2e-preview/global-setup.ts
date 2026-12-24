import { execSync } from 'node:child_process';

/**
 * Builds both production bundles the specs serve: `dist/` for `/` and `dist-app/` for `/app/`.
 * Set E2E_SKIP_BUILD=1 to reuse them.
 */
export default function globalSetup() {
  if (process.env.E2E_SKIP_BUILD) return;
  execSync('npm run build', { stdio: 'inherit', env: { ...process.env, NEXMAP_BASE: '/' } });
  execSync('npx vite build --base=/app/ --outDir dist-app', { stdio: 'inherit' });
}
