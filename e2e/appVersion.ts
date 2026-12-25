/** Vite puts the version into the app's own code; a test that imports from it has to say one. */
(globalThis as { __APP_VERSION__?: string }).__APP_VERSION__ ??= 'e2e';
export {};
