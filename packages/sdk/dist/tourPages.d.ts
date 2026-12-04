/**
 * Which tour plays on which page of your website. A tour's page is a path (`/pricing`) or a
 * pattern for pages that share one layout (`/blog/*`). The most specific match wins.
 */
/** `/pricing/` → `/pricing`; query and hash dropped. */
export declare function cleanPath(pathname: string): string;
export declare function pageMatches(pattern: string, pathname: string): boolean;
/** The tour for this page: an exact path beats a pattern, a longer pattern beats a shorter one. */
export declare function tourForPage<T extends {
    pagePath: string | null;
}>(tours: T[], pathname: string): T | null;
/** The tour spots on this page: every `data-sts-step` name, in page order. */
export declare function sectionsOnPage(): string[];
