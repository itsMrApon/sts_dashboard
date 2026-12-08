/**
 * Approaching a lead: the creator approves a lead (with how to reach them and what to say), it
 * waits in "Ready to approach" on Lead → Calendar, and a slot is booked by dragging it onto the
 * week or with Sort. Plain data and pure helpers, used on the server and in the browser.
 */

export const APPROACH_CHANNELS = [
  { id: 'call', label: 'Call' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'email', label: 'Email' },
  { id: 'visit', label: 'Visit' },
] as const
export type ApproachChannel = (typeof APPROACH_CHANNELS)[number]['id']

export const APPROACH_PRIORITIES = [
  { id: 1, label: 'High' },
  { id: 2, label: 'Normal' },
  { id: 3, label: 'Low' },
] as const

export function isApproachChannel(value: unknown): value is ApproachChannel {
  return APPROACH_CHANNELS.some((channel) => channel.id === value)
}

export function approachChannelLabel(value: string | null | undefined): string {
  return APPROACH_CHANNELS.find((channel) => channel.id === value)?.label ?? 'Call'
}

/** The plan note's limit (the calendar shows it whole in the slot's sheet). */
export const APPROACH_NOTE_MAX = 1000

/** How long a booked slot counts as "now" before it is missed (the default slot length). */
export const APPROACH_SLOT_MINUTES = 20

/** booked: waiting for its time · done: marked approached · missed: the time passed without it. */
export type ApproachState = 'booked' | 'done' | 'missed'

export function approachState(approachAt: Date, approachedAt: Date | null, now = new Date()): ApproachState {
  if (approachedAt) return 'done'
  return approachAt.getTime() + APPROACH_SLOT_MINUTES * 60_000 < now.getTime() ? 'missed' : 'booked'
}

/** Sort's settings, kept in the browser. Hours are 24h, inside the calendar's 08:00–20:00. */
export type SortSettings = {
  startHour: number
  endHour: number
  minutes: number
  perDay: number
  /** 0 Sunday … 6 Saturday */
  days: number[]
}

export const DEFAULT_SORT_SETTINGS: SortSettings = {
  startHour: 10,
  endHour: 18,
  minutes: APPROACH_SLOT_MINUTES,
  perDay: 8,
  days: [1, 2, 3, 4, 5],
}

export function sanitizeSortSettings(raw: unknown): SortSettings {
  const value = raw && typeof raw === 'object' ? (raw as Partial<Record<keyof SortSettings, unknown>>) : {}
  const int = (input: unknown, min: number, max: number, fallback: number) =>
    typeof input === 'number' && Number.isFinite(input) ? Math.min(max, Math.max(min, Math.round(input))) : fallback
  const startHour = int(value.startHour, 8, 19, DEFAULT_SORT_SETTINGS.startHour)
  const endHour = int(value.endHour, startHour + 1, 20, Math.max(startHour + 1, DEFAULT_SORT_SETTINGS.endHour))
  const days = Array.isArray(value.days)
    ? [...new Set(value.days.filter((day): day is number => Number.isInteger(day) && day >= 0 && day <= 6))].sort()
    : DEFAULT_SORT_SETTINGS.days
  return {
    startHour,
    endHour,
    minutes: int(value.minutes, 10, 120, DEFAULT_SORT_SETTINGS.minutes),
    perDay: int(value.perDay, 1, 30, DEFAULT_SORT_SETTINGS.perDay),
    days: days.length ? days : DEFAULT_SORT_SETTINGS.days,
  }
}

type Interval = { start: Date; end: Date }

/** One key per local day (Sort's per-day limit). */
export function approachDayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
}

/**
 * Sort: give each lead (already in the order to book them) the next free slot inside the working
 * hours, skipping busy times and full days. Looks up to three weeks ahead; leads that don't fit
 * are left out.
 */
export function proposeApproachSlots<Lead extends { id: string }>(
  leads: Lead[],
  busy: Interval[],
  bookedPerDay: Map<string, number>,
  settings: SortSettings,
  now = new Date(),
): Array<{ lead: Lead; start: Date }> {
  const slotMs = settings.minutes * 60_000
  const perDay = new Map(bookedPerDay)
  const taken = [...busy]
  const result: Array<{ lead: Lead; start: Date }> = []

  // First slot: the next boundary of the slot length after now.
  const cursor = new Date(now)
  cursor.setSeconds(0, 0)
  const step = settings.minutes
  cursor.setMinutes(Math.ceil(cursor.getMinutes() / step) * step)

  let leadIndex = 0
  for (let dayOffset = 0; dayOffset < 21 && leadIndex < leads.length; dayOffset++) {
    const day = new Date(now)
    day.setHours(0, 0, 0, 0)
    day.setDate(day.getDate() + dayOffset)
    if (!settings.days.includes(day.getDay())) continue
    const key = approachDayKey(day)
    const dayStart = new Date(day)
    dayStart.setHours(settings.startHour, 0, 0, 0)
    const dayEnd = new Date(day)
    dayEnd.setHours(settings.endHour, 0, 0, 0)
    let slot = dayOffset === 0 && cursor > dayStart ? new Date(cursor) : dayStart

    while (leadIndex < leads.length && (perDay.get(key) ?? 0) < settings.perDay) {
      const end = new Date(slot.getTime() + slotMs)
      if (end > dayEnd) break
      const clash = taken.find((interval) => interval.start < end && interval.end > slot)
      if (clash) {
        // Jump past the clash, back onto the slot grid.
        const from = clash.end.getTime() - dayStart.getTime()
        slot = new Date(dayStart.getTime() + Math.ceil(from / slotMs) * slotMs)
        continue
      }
      result.push({ lead: leads[leadIndex], start: slot })
      taken.push({ start: slot, end })
      perDay.set(key, (perDay.get(key) ?? 0) + 1)
      leadIndex += 1
      slot = end
    }
  }
  return result
}
