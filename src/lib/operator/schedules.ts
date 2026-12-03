import 'server-only'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { appendToConversation } from '@/lib/messages/conversationStore'
import { prismaClient } from '@/lib/prismaClient'

/**
 * Scheduled /ai jobs: "every weekday at 8, tell me who is waiting". A schedule keeps the job in
 * the creator's words, the days and local time it runs, and the Messages chat its runs post into.
 * The background runner (src/trigger/aiSchedules.ts, src/inngest) checks every 15 minutes; this
 * file owns the time maths and the rows. Running a job is lib/operator/scheduleRunner.ts.
 */

/** Short names, Sunday first, matching Date.getUTCDay(). */
export const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const
export type WeekdayName = (typeof WEEKDAY_NAMES)[number]
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** Enough for a morning check, a weekly follow-up and a few more; each run costs the creator's key. */
export const MAX_SCHEDULES = 10
const TICK_MINUTES = 15

export type ScheduleRule = { days: number[]; minuteOfDay: number; timezone: string }

export type ScheduleView = {
  id: string
  title: string
  job: string
  /** "Mon–Fri at 08:00" */
  when: string
  timezone: string
  enabled: boolean
  threadId: string | null
  nextRunAt: string
  lastRunAt: string | null
  lastError: string | null
  runCount: number
}

export class ScheduleInputError extends Error {}

export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.length > 64) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return true
  } catch {
    return false
  }
}

/** "08:00", "8:30", "8am", "8.30 pm" → minutes after midnight, or null. */
export function parseTimeOfDay(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const match = value.trim().toLowerCase().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/)
  if (!match) return null
  let hour = Number(match[1])
  const minute = Number(match[2] ?? 0)
  if (match[3]) {
    if (hour < 1 || hour > 12) return null
    hour = (hour % 12) + (match[3] === 'pm' ? 12 : 0)
  }
  if (hour > 23 || minute > 59) return null
  return hour * 60 + minute
}

function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date)
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value ?? 0)
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') % 24, minute: get('minute'), second: get('second') }
}

/** How far the zone is ahead of UTC at that moment, in ms. */
function offsetMs(date: Date, timeZone: string): number {
  const p = zonedParts(date, timeZone)
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(date.getTime() / 1000) * 1000
}

/** The UTC moment of a local date and time in the zone (checked twice for daylight saving days). */
function zonedToUtc(year: number, month: number, day: number, minuteOfDay: number, timeZone: string): Date {
  const wall = Date.UTC(year, month - 1, day, Math.floor(minuteOfDay / 60), minuteOfDay % 60)
  let utc = wall - offsetMs(new Date(wall), timeZone)
  utc = wall - offsetMs(new Date(utc), timeZone)
  return new Date(utc)
}

/** The first run strictly after `after`, on one of the rule's days at its local time. */
export function nextRunAfter(rule: ScheduleRule, after: Date): Date {
  const local = zonedParts(after, rule.timezone)
  for (let offset = 0; offset <= 8; offset += 1) {
    const day = new Date(Date.UTC(local.year, local.month - 1, local.day + offset))
    if (!rule.days.includes(day.getUTCDay())) continue
    const run = zonedToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), rule.minuteOfDay, rule.timezone)
    if (run.getTime() > after.getTime()) return run
  }
  // Unreachable with at least one day; a week later keeps a broken row harmless.
  return new Date(after.getTime() + 7 * 24 * 60 * 60 * 1000)
}

function clock(minuteOfDay: number): string {
  return `${String(Math.floor(minuteOfDay / 60)).padStart(2, '0')}:${String(minuteOfDay % 60).padStart(2, '0')}`
}

/** "Every day", "Mon–Fri", "Sun–Thu", "Mon, Wed and Fri", each with " at 08:00". */
export function describeWhen(days: number[], minuteOfDay: number): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b)
  const key = sorted.join(',')
  const which =
    sorted.length === 7
      ? 'Every day'
      : key === '1,2,3,4,5'
        ? 'Mon–Fri'
        : key === '0,1,2,3,4'
          ? 'Sun–Thu'
          : sorted.length === 1
            ? `Every ${WEEKDAY_SHORT[sorted[0]!]}`
            : `${sorted.slice(0, -1).map((d) => WEEKDAY_SHORT[d]).join(', ')} and ${WEEKDAY_SHORT[sorted[sorted.length - 1]!]}`
  return `${which} at ${clock(minuteOfDay)}`
}

/** Day names ("monday", "weekdays", "every day"…) → day numbers. */
export function parseDays(value: unknown): number[] | null {
  const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,\s]+/) : []
  const days = new Set<number>()
  for (const raw of items) {
    if (typeof raw !== 'string') continue
    const word = raw.trim().toLowerCase()
    if (!word) continue
    if (word === 'everyday' || word === 'daily' || word === 'every_day' || word === 'all') [0, 1, 2, 3, 4, 5, 6].forEach((d) => days.add(d))
    else if (word === 'weekdays') [1, 2, 3, 4, 5].forEach((d) => days.add(d))
    else {
      const index = WEEKDAY_NAMES.findIndex((name) => name.startsWith(word.slice(0, 3)))
      if (index >= 0) days.add(index)
    }
  }
  return days.size ? [...days].sort((a, b) => a - b) : null
}

type Row = Awaited<ReturnType<typeof prismaClient.aiSchedule.findFirstOrThrow>>

function toView(row: Row): ScheduleView {
  return {
    id: row.id,
    title: row.title,
    job: row.job,
    when: describeWhen(row.days, row.minuteOfDay),
    timezone: row.timezone,
    enabled: row.enabled,
    threadId: row.threadId,
    nextRunAt: row.nextRunAt.toISOString(),
    lastRunAt: row.lastRunAt?.toISOString() ?? null,
    lastError: row.lastError,
    runCount: row.runCount,
  }
}

/** A moment in the creator's zone, for replies: "Tue 9 Dec, 08:00". */
export function formatLocal(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date)
}

/**
 * Saves a schedule and opens its own chat in Messages, which says what will happen. Runs land on
 * the next 15-minute tick at or after the time.
 */
export async function createSchedule(
  userId: string,
  input: { title: string; job: string; days: number[]; minuteOfDay: number; timezone: string },
): Promise<ScheduleView> {
  const title = input.title.replace(/\s+/g, ' ').trim().slice(0, 120)
  const job = input.job.trim().slice(0, 2000)
  if (!title || !job) throw new ScheduleInputError('Give the job a short title and say what to do each time.')
  if (!input.days.length) throw new ScheduleInputError('Say which days it runs.')
  if (!isTimeZone(input.timezone)) throw new ScheduleInputError('That time zone is not one I know. Use a name like Asia/Dhaka.')
  if (input.minuteOfDay < 0 || input.minuteOfDay >= 24 * 60) throw new ScheduleInputError('Give a time like 08:00.')
  const count = await prismaClient.aiSchedule.count({ where: { userId } })
  if (count >= MAX_SCHEDULES) throw new ScheduleInputError(`You have ${MAX_SCHEDULES} scheduled jobs already. Stop one first.`)

  const business = await getCreatorBusiness(userId)
  if (!business) throw new ScheduleInputError('Set up your business first.')

  const rule = { days: input.days, minuteOfDay: input.minuteOfDay, timezone: input.timezone }
  const nextRunAt = nextRunAfter(rule, new Date())
  const when = describeWhen(rule.days, rule.minuteOfDay)
  const chat = await appendToConversation({
    roomName: business.roomName,
    userId,
    externalId: `assistant:${crypto.randomUUID()}`,
    messages: [
      {
        role: 'assistant',
        content: `Scheduled: ${when} (${rule.timezone}). Each time I'll do this and post what I find here:\n\n${job}\n\nFirst run: ${formatLocal(nextRunAt, rule.timezone)}. Messages to customers stay drafts for you to send.`,
        timestamp: new Date().toISOString(),
      },
    ],
  })
  await prismaClient.messageConversation.update({ where: { id: chat.id }, data: { title } })

  const row = await prismaClient.aiSchedule.create({
    data: { userId, title, job, days: rule.days, minuteOfDay: rule.minuteOfDay, timezone: rule.timezone, threadId: chat.id, nextRunAt },
  })
  return toView(row)
}

export async function listSchedules(userId: string): Promise<ScheduleView[]> {
  const rows = await prismaClient.aiSchedule.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } })
  return rows.map(toView)
}

export async function scheduleForThread(userId: string, threadId: string): Promise<ScheduleView | null> {
  const row = await prismaClient.aiSchedule.findFirst({ where: { userId, threadId } })
  return row ? toView(row) : null
}

/** Pause or resume. Resuming picks the next time from now, so missed runs are not caught up. */
export async function setScheduleEnabled(userId: string, id: string, enabled: boolean): Promise<ScheduleView> {
  const row = await prismaClient.aiSchedule.findFirst({ where: { id, userId } })
  if (!row) throw new ScheduleInputError('That scheduled job is gone.')
  const updated = await prismaClient.aiSchedule.update({
    where: { id },
    data: { enabled, ...(enabled ? { nextRunAt: nextRunAfter(row, new Date()) } : {}) },
  })
  return toView(updated)
}

/** Stops a job for good. Its chat stays in Messages with the past runs. */
export async function deleteSchedule(userId: string, id: string): Promise<void> {
  const { count } = await prismaClient.aiSchedule.deleteMany({ where: { id, userId } })
  if (!count) throw new ScheduleInputError('That scheduled job is gone.')
}

/**
 * The schedules due now, each moved to its next time in the same update, so two runners (or two
 * ticks) never start the same run twice. Returns the ids to run.
 */
export async function claimDueSchedules(now = new Date(), limit = 50): Promise<string[]> {
  // Due within this tick: a job at 08:05 starts on the 08:00 run, not 08:15.
  const horizon = new Date(now.getTime() + (TICK_MINUTES - 1) * 60 * 1000)
  const due = await prismaClient.aiSchedule.findMany({
    where: { enabled: true, nextRunAt: { lte: horizon } },
    orderBy: { nextRunAt: 'asc' },
    take: limit,
  })
  const claimed: string[] = []
  for (const row of due) {
    const { count } = await prismaClient.aiSchedule.updateMany({
      where: { id: row.id, nextRunAt: row.nextRunAt },
      data: { nextRunAt: nextRunAfter(row, horizon) },
    })
    if (count === 1) claimed.push(row.id)
  }
  return claimed
}
