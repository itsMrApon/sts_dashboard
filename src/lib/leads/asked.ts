import type { AskedCalc } from '@/lib/leads/callGuide/guide'

/**
 * Asked (their number): the playbook's second step. Owners don't know what a problem costs them,
 * so the number is worked out with them on a call in the lead page's call guide; the guide fills
 * these fields (CallIntelLead.asked*). Client-safe: the lead page, its actions and the AI context.
 */

export const ASKED_PERIODS = [
  { id: 'week', label: 'a week' },
  { id: 'month', label: 'a month' },
  { id: 'year', label: 'a year' },
  { id: 'once', label: 'one time' },
] as const
export type AskedPeriod = (typeof ASKED_PERIODS)[number]['id']

export const ASKED_FROM = [
  { id: 'call', label: 'On a call' },
  { id: 'visit', label: 'In person' },
  { id: 'meeting', label: 'In a meeting' },
] as const
export type AskedFrom = (typeof ASKED_FROM)[number]['id']

/** Lowercase like Order.currency. The common ones first; the call guide's select offers these. */
export const ASKED_CURRENCIES = ['usd', 'bdt', 'eur', 'gbp', 'inr', 'cad', 'aud', 'aed'] as const

export type LeadAsked = {
  /** The calculators' problem lines. */
  problem: string | null
  /** Per month: the sum of what the calculators worked out. */
  cost: number | null
  currency: string | null
  period: AskedPeriod | null
  from: AskedFrom | null
  at: string | null
  /** Worked out with them in the call guide, one per calculator. */
  calcs?: AskedCalc[]
}

export const isAskedPeriod = (value: unknown): value is AskedPeriod =>
  typeof value === 'string' && ASKED_PERIODS.some((period) => period.id === value)
export const isAskedFrom = (value: unknown): value is AskedFrom =>
  typeof value === 'string' && ASKED_FROM.some((from) => from.id === value)
export const isAskedCurrency = (value: unknown): value is string => typeof value === 'string' && /^[a-z]{3}$/.test(value)

/** The step is done once a number has been worked out with them. */
export const askedDone = (asked: LeadAsked | null | undefined) => Boolean(asked?.problem && asked.cost != null)

/** "$2,000 a month", "BDT 15,000 a week". */
export function formatAskedCost(cost: number, currency: string | null, period: AskedPeriod | null): string {
  let amount: string
  try {
    amount = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: (currency || 'usd').toUpperCase(),
      maximumFractionDigits: 0,
    }).format(cost)
  } catch {
    amount = `${cost.toLocaleString('en-US')} ${(currency || '').toUpperCase()}`.trim()
  }
  const per = ASKED_PERIODS.find((item) => item.id === period)?.label
  return per ? `${amount} ${per}` : amount
}

/** For the AI's notes on a person: their problem and what they can win back, from the call guide. */
export function askedContextLines(asked: LeadAsked): string[] {
  const lines: string[] = []
  if (asked.problem) lines.push(`Their problem: ${asked.problem}`)
  // Worked out on a call from their own answers: speak to what they can get back, not what they lose.
  for (const calc of asked.calcs ?? []) {
    lines.push(
      `Worked out with them on a call — ${calc.title}: about ${formatAskedCost(calc.lossMonthly, calc.currency, 'month')} slips away; ` +
        `getting back ${calc.percent}% is about ${formatAskedCost(calc.recoveredMonthly, calc.currency, 'month')}.`,
    )
  }
  return lines
}
