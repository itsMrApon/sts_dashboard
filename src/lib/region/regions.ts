/**
 * Where a creator's customers are. Asked at onboarding and kept on the business: one account is one
 * market, with one Stripe and one region (another market is another account). It decides how a phone
 * number typed without a country code is read (normalizePhone). Every region is still served by the
 * one server. Client-safe.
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

/** Places people write in "Where is it based?", as whole words. Unlisted places fall back to the timezone. */
const PLACES: Record<Region, RegExp> = {
  us: /\b(usa|u\.s\.a?|united states|america|canada|mexico|brazil|new york|nyc|california|texas|florida|los angeles|chicago|houston|miami|toronto)\b|,\s*(a[klrz]|c[aot]|d[ce]|fl|ga|hi|i[adln]|k[sy]|la|m[adeinost]|n[cdehjmvy]|o[hkr]|pa|ri|s[cd]|t[nx]|ut|v[at]|w[aivy])\s*$/i,
  eu: /\b(uk|united kingdom|england|scotland|ireland|london|germany|berlin|france|paris|spain|madrid|italy|rome|netherlands|amsterdam|sweden|norway|denmark|poland|portugal|europe|nigeria|kenya|south africa|egypt|africa)\b/i,
  asia: /\b(bangladesh|dhaka|chittagong|chattogram|sylhet|khulna|rajshahi|india|delhi|mumbai|kolkata|bangalore|pakistan|karachi|lahore|nepal|sri lanka|singapore|malaysia|indonesia|thailand|vietnam|philippines|japan|tokyo|china|korea|dubai|uae|saudi arabia|australia|sydney|asia)\b|বাংলাদেশ|ঢাকা/i,
}

/** The region a typed place clearly names; null when it names none, or more than one. */
export function regionFromPlace(place: string): Region | null {
  const hits = REGIONS.map((region) => region.id).filter((id) => PLACES[id].test(place.trim()))
  return hits.length === 1 ? hits[0]! : null
}

/** Best guess to preselect: the place they typed, else their browser's timezone. */
export function guessRegion(place: string, timezone: string | null | undefined): Region | null {
  return regionFromPlace(place) ?? regionFromTimezone(timezone)
}
