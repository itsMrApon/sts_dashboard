/**
 * The creator's logo: shown top left of the side rail and as their bot in Messages (the STS mark
 * when there is none). Stored on the business profile as a data: URL, so it needs no file storage.
 *
 * SVG is kept as uploaded; a photo is shrunk in the browser to LOGO_PX first. A logo is only ever
 * drawn with <img>, where an SVG's scripts and links do not run.
 */

export const LOGO_PX = 256
/** About 45 KB of file once base64 is decoded: plenty for an SVG or a 256px WebP/PNG. */
export const LOGO_MAX_CHARS = 60_000
export const LOGO_SVG_MAX_BYTES = 40 * 1024

const LOGO_DATA_URL = /^data:image\/(svg\+xml|png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/

export function isLogoDataUrl(value: unknown): value is string {
  return typeof value === 'string' && value.length <= LOGO_MAX_CHARS && LOGO_DATA_URL.test(value)
}

/**
 * A stored logo, or null (then the STS mark shows). Also takes an https link: business profiles
 * made before uploads could carry one.
 */
export function readStoredLogo(value: string | null | undefined): string | null {
  if (isLogoDataUrl(value)) return value
  return typeof value === 'string' && /^https:\/\/[^\s"'<>]{4,500}$/i.test(value) ? value : null
}
