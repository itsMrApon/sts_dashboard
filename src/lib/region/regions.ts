/**
 * Where a creator's customers are. Asked at onboarding and kept on the business: one account is one
 * market, with one Stripe and one region (another market is another account). It decides how a phone
 * number typed without a country code is read (normalizePhone) and, for accounts made since
 * onboarding asks it first, which database holds the account (src/lib/db). Client-safe.
 */

export const REGIONS = [
  { id: 'us', label: 'USA & Americas' },
  { id: 'eu', label: 'Europe & Africa' },
  { id: 'asia', label: 'Asia & Pacific' },
] as const

export type Region = (typeof REGIONS)[number]['id']

export function isRegion(value: unknown): value is Region {
  return REGIONS.some((region) => region.id === value)
}

export function readRegion(value: unknown): Region | null {
  return isRegion(value) ? value : null
}

/** The region of a browser timezone ("Asia/Dhaka"); null when it names no place (UTC). */
export function regionFromTimezone(timezone: string | null | undefined): Region | null {
  const area = timezone?.split('/')[0]
  if (area === 'America' || area === 'US' || area === 'Canada') return 'us'
  if (area === 'Europe' || area === 'Africa' || area === 'Atlantic') return 'eu'
  if (area === 'Asia' || area === 'Australia' || area === 'Pacific' || area === 'Indian') return 'asia'
  return null
}
