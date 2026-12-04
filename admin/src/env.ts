/**
 * Build-time flags only.
 *
 * `mock/demo.ts` carries the demo dataset and credentials; nothing outside the
 * dev-only dynamic import may statically import it, or the production bundle
 * keeps all of it (issue #156 release hygiene).
 */
export function isDemoMode(): boolean {
  return import.meta.env.DEV && import.meta.env.VITE_ADMIN_DEMO === 'true'
}
