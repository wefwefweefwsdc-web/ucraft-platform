/**
 * Runs once when the server process starts — never during `next build`.
 *
 * Grant Fest's payment follow-up runs in `after()`, which dies with the
 * process, so the retries for it have to start with the process too; see
 * src/lib/grantfest/catchUp.ts.
 *
 * The import stays inside the `if`: Next also compiles this file for the Edge
 * runtime, and webpack leaves a module out of that bundle only when it sits in
 * a branch that is false at compile time. After an early `return` it is still
 * bundled, and the store's `node:fs` fails the build.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startCatchUp } = await import('@/lib/grantfest/catchUp');
    startCatchUp();
  }
}
