/**
 * Is the build that a new service worker has just stored another one than the page runs?
 * Pages come from the network first, so after a deploy the page is usually the new build already
 * and only its worker is late: telling that person to reload would be wrong.
 *
 * `script` is the address of the main script this page loads. Its name changes with every build, and the
 * stored page (`page`) names the one it loads. When that can't be told, the answer is yes: a
 * reload too many does no harm, an old build kept unknowingly may.
 */
export async function isNewerBuild(page: string, script: string): Promise<boolean> {
  try {
    const stored = await caches.match(page);
    if (!stored) return true;
    return !(await stored.text()).includes(`"${new URL(script).pathname}"`);
  } catch {
    return true; // storage is blocked
  }
}
