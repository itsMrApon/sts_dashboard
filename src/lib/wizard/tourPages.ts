/**
 * Website tour pages (client + server safe). The SDK has the same rules in
 * packages/sdk/src/tourPages.ts: keep the two in step.
 */

export const PAGE_PATH_MAX = 200

/**
 * A page path as the creator types it: `/pricing`, `pricing/`, `https://site.com/pricing?x=1`, or a
 * pattern `/blog/*` (`/*`: every page without a tour of its own). Returns the clean path, or null when it is not a page path.
 */
export function normalizePagePath(input: string): string | null {
  let value = input.trim()
  if (!value) return null
  try {
    if (/^https?:\/\//iu.test(value)) value = new URL(value).pathname
  } catch {
    return null
  }
  value = value.split(/[?#]/u)[0] ?? ''
  if (!value.startsWith('/')) value = `/${value}`
  value = value.replace(/\/{2,}/gu, '/')
  const wildcard = value.endsWith('/*')
  let base = (wildcard ? value.slice(0, -2) : value) || '/'
  if (base.length > 1) base = base.replace(/\/+$/u, '')
  if (!/^\/[\w\-./~%]*$/u.test(base) || base.includes('*')) return null
  const path = wildcard ? `${base === '/' ? '' : base}/*` : base || '/'
  return path.length <= PAGE_PATH_MAX ? path : null
}

/** How a page reads in the dashboard: `/` is Home. */
export function pageLabel(path: string | null): string {
  if (!path || path === '/') return 'Home'
  return path
}

export const isPagePattern = (path: string) => path.endsWith('/*')

/** Same rule as the SDK: `/blog/*` covers `/blog/anything`, a plain path only itself. */
export function pageMatches(pattern: string, path: string): boolean {
  if (isPagePattern(pattern)) {
    const base = pattern.slice(0, -2)
    return path.startsWith(`${base}/`) && path.length > base.length + 1
  }
  return pattern === path
}
