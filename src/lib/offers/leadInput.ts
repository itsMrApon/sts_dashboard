/**
 * Lead fields from the share link: an email or a WhatsApp number, plus an optional name.
 * Names keep their original Unicode (Bangla included); only trimmed and length-capped.
 */

import type { Region } from '@/lib/region/regions'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const NAME_MAX = 100

export function normalizeEmail(value: string): string | null {
  const email = value.trim().toLowerCase()
  return email.length <= 255 && EMAIL_RE.test(email) ? email : null
}

/**
 * E.164-style number, or null when its country isn't clear. "+" or "00" means the country code is
 * there. Without one, a US/Canada number gets +1 when buyers are in the Americas (or no region is
 * set); elsewhere only a number long enough to hold its code is taken. Never guesses a country.
 */
export function normalizePhone(value: string, region: Region | null): string | null {
  const trimmed = value.trim()
  const digits = trimmed.replace(/\D/g, '')
  const international = trimmed.startsWith('+') ? digits : digits.startsWith('00') ? digits.slice(2) : null
  if (international !== null) return /^[1-9]\d{7,14}$/.test(international) ? `+${international}` : null

  if (region === null || region === 'us') {
    const national = /^1?([2-9]\d{2}[2-9]\d{6})$/.exec(digits)?.[1]
    if (national) return `+1${national}`
  }
  return /^[1-9]\d{11,14}$/.test(digits) ? `+${digits}` : null
}

export function normalizeName(value: string | null | undefined): string | null {
  const name = value?.trim().replace(/\s+/g, ' ').slice(0, NAME_MAX)
  return name || null
}

/** Campaign tag from ?src= (e.g. whatsapp, email, instagram). */
export function normalizeSource(value: string | null | undefined): string | null {
  const source = value?.trim().toLowerCase().slice(0, 32)
  return source && /^[a-z0-9_-]+$/.test(source) ? source : null
}
