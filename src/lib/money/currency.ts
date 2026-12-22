/**
 * Money as Stripe stores it: a whole number of the currency's smallest unit ("minor": cents for
 * usd and eur, but yen itself for jpy) plus a lowercase ISO code. A project's currency is whatever
 * its Stripe price is in. Client-safe. https://docs.stripe.com/currencies
 */

const ZERO_DECIMAL = new Set(['bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'vnd', 'vuv', 'xaf', 'xof', 'xpf'])
const THREE_DECIMAL = new Set(['bhd', 'jod', 'kwd', 'omr', 'tnd'])
/** Sent to Stripe with two decimals that must be 00. */
const WHOLE_ONLY = new Set(['isk', 'ugx'])

/** Stripe's smallest charge where it isn't 0.50, in minor units. */
const MIN_CHARGE: Record<string, number> = {
  aed: 200, czk: 1500, dkk: 250, gbp: 30, hkd: 400, huf: 17500, jpy: 50, krw: 50, mxn: 1000, myr: 200, nok: 300, pln: 200, ron: 200, sek: 300, thb: 1000,
}

/** Offered under + New, after the Stripe account's own currency. */
export const COMMON_CURRENCIES = ['usd', 'eur', 'gbp', 'cad', 'aud', 'inr', 'bdt', 'aed', 'sgd', 'jpy', 'chf', 'sek'] as const

export function isCurrencyCode(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z]{3}$/.test(value)
}

function decimals(currency: string): number {
  if (ZERO_DECIMAL.has(currency)) return 0
  return THREE_DECIMAL.has(currency) ? 3 : 2
}

/** The largest amount we take. Stripe allows 8 digits for most currencies; rupiah needs more (and fits an int column). */
export function maxCharge(currency: string): number {
  return currency === 'idr' ? 2_000_000_000 : 99_999_999
}

export function minCharge(currency: string): number {
  return MIN_CHARGE[currency] ?? (decimals(currency) === 2 ? 50 : 1)
}

/** 14000 eur → "€140", 1250 usd → "$12.50", 5000 jpy → "¥5,000". */
export function formatMinor(minor: number, currency: string): string {
  const code = currency.toLowerCase()
  const digits = decimals(code)
  const scale = 10 ** digits
  const shown = minor % scale ? digits : 0
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: code.toUpperCase(),
    minimumFractionDigits: shown,
    maximumFractionDigits: shown,
  }).format(minor / scale)
}

/** For an amount field: 1250 usd → "12.50", 5000 usd → "50", 5000 jpy → "5000". */
export function minorToInput(minor: number, currency: string): string {
  const digits = decimals(currency)
  const scale = 10 ** digits
  return (minor / scale).toFixed(minor % scale ? digits : 0)
}

/** What was typed, in minor units: "12.50" usd → 1250, "5000" jpy → 5000. NaN when it isn't a number. */
export function inputToMinor(value: string, currency: string): number {
  const amount = value.trim() === '' ? NaN : Number(value)
  if (WHOLE_ONLY.has(currency)) return Math.round(amount) * 100
  // Stripe takes three-decimal currencies only with a last digit of 0.
  if (THREE_DECIMAL.has(currency)) return Math.round(amount * 100) * 10
  return Math.round(amount * 10 ** decimals(currency))
}
