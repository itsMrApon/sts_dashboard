/**
 * Which tour plays on which page of your website. A tour's page is a path (`/pricing`) or a
 * pattern for pages that share one layout (`/blog/*`). The most specific match wins.
 */

/** `/pricing/` → `/pricing`; query and hash dropped. */
export function cleanPath(pathname: string): string {
  const path = pathname.split(/[?#]/)[0] || '/'
  return path.length > 1 ? path.replace(/\/+$/u, '') || '/' : '/'
}

export function pageMatches(pattern: string, pathname: string): boolean {
  const path = cleanPath(pathname)
  if (pattern.endsWith('/*')) {
    const base = pattern.slice(0, -2)
    return path.startsWith(`${base}/`) && path.length > base.length + 1
  }
  return cleanPath(pattern) === path
}

/** The tour for this page: an exact path beats a pattern, a longer pattern beats a shorter one. */
export function tourForPage<T extends { pagePath: string | null }>(tours: T[], pathname: string): T | null {
  const matches = tours.filter((tour) => tour.pagePath && pageMatches(tour.pagePath, pathname))
  matches.sort((a, b) => {
    const exactA = a.pagePath!.endsWith('/*') ? 0 : 1
    const exactB = b.pagePath!.endsWith('/*') ? 0 : 1
    return exactB - exactA || b.pagePath!.length - a.pagePath!.length
  })
  return matches[0] ?? null
}

/** The tour spots on this page: every `data-sts-step` name, in page order. */
export function sectionsOnPage(): string[] {
  if (typeof document === 'undefined') return []
  const names = Array.from(document.querySelectorAll<HTMLElement>('[data-sts-step]')).map((el) => el.dataset.stsStep ?? '')
  return [...new Set(names.filter((name) => /^[\w-]{1,60}$/u.test(name)))].slice(0, 50)
}
