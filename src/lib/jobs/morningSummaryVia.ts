/** Where the morning summary goes (Lead → Automation). Client-safe. */
export type MorningSummaryVia = 'email' | 'telegram' | 'off'
export const isMorningSummaryVia = (value: unknown): value is MorningSummaryVia => value === 'email' || value === 'telegram' || value === 'off'
