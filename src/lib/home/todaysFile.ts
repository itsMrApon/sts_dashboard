import 'server-only'
import { Prisma } from '@prisma/client'
import { loadBrainSummary, type BrainSummary } from '@/app/(protectedRoutes)/ai-agents/brain/_lib/loadBrainSummary'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { isTimeZone } from '@/lib/operator/schedules'
import { prismaClient } from '@/lib/prismaClient'
import { KIND_SEGMENT, SOCIAL_LIBRARY, type SocialChannel } from '@/lib/social/library'

/**
 * Today's File on /home: four moves only the creator can make (call a lead, share a project, make
 * content, teach the Brain). Picked once per local day from data the app already has, then stored,
 * so the file stays the same all day and the done ticks survive reloads. Nothing here repeats
 * Notifications: those are the AI asking for OKs; these are the creator's own moves.
 */

export const MOVE_AREAS = ['lead', 'project', 'content', 'brain', 'own'] as const
export type MoveArea = (typeof MOVE_AREAS)[number]

export type TodaysMove = {
  /** Stable within the day: the slot ("lead", "project"…), kept when the creator writes their own. */
  id: string
  area: MoveArea
  title: string
  detail: string
  /** Where the creator does it. Null for their own written moves. */
  href: string | null
  /** Picture for the card (a project thumbnail). The card draws art when null. */
  image: string | null
  done: boolean
}

export type TodaysFileView = {
  day: string
  number: number
  /** "Wed 3 Dec". */
  dateLabel: string
  moves: TodaysMove[]
  /** Days in a row with every move done, today included once it is. */
  streak: number
}

export class TodaysFileInputError extends Error {}

const DAY = 86_400_000
const TITLE_MAX = 140
const SOCIAL_KINDS_FOR_MOVES = new Set(['prompt', 'skill', 'workflow'])

/* ------------------------------------------------------------------ days and time zones */

function localParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(date)
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value ?? 0)
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') % 24, minute: get('minute') }
}

/** The creator's local day as YYYY-MM-DD. */
export function localDay(now: Date, timeZone: string): string {
  const p = localParts(now, timeZone)
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

/** The UTC moment the creator's local day ends (midnight tonight, their time). */
function endOfLocalDay(now: Date, timeZone: string): Date {
  const p = localParts(now, timeZone)
  const minutesLeft = 24 * 60 - (p.hour * 60 + p.minute)
  return new Date(Math.floor(now.getTime() / 60_000) * 60_000 + minutesLeft * 60_000)
}

function previousDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) - DAY).toISOString().slice(0, 10)
}

function dateLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)))
}

/** Same seed all day, different each day: picks stay stable across reloads. */
function daySeed(day: string): number {
  let hash = 0
  for (const char of day) hash = (hash * 31 + char.charCodeAt(0)) | 0
  return Math.abs(hash)
}

function inDays(target: Date, now: Date): string {
  const days = Math.round((target.getTime() - now.getTime()) / DAY)
  if (days <= 0) return 'today'
  if (days === 1) return 'tomorrow'
  return `in ${days} days`
}

/* ------------------------------------------------------------------ picking the moves */

async function leadMove(userId: string, now: Date, timeZone: string): Promise<TodaysMove> {
  const open = { userId, outboundStatus: { not: 'DONE' as const } }
  const due = await prismaClient.callIntelLead.findFirst({
    where: { ...open, nextFollowUpAt: { lte: endOfLocalDay(now, timeZone) } },
    orderBy: { nextFollowUpAt: 'asc' },
    select: { id: true, name: true, company: true, nextFollowUpAt: true },
  })
  if (due) {
    const late = due.nextFollowUpAt ? Math.floor((now.getTime() - due.nextFollowUpAt.getTime()) / DAY) : 0
    return {
      id: 'lead',
      area: 'lead',
      title: `Follow up with ${due.name}`,
      detail: [due.company, late > 0 ? `${late} day${late === 1 ? '' : 's'} late` : 'Due today'].filter(Boolean).join(' · '),
      href: `/lead/${due.id}`,
      image: null,
      done: false,
    }
  }

  const stale = await prismaClient.callIntelLead.findFirst({
    where: { userId, outboundStatus: 'ON_PROCESS', updatedAt: { lte: new Date(now.getTime() - 3 * DAY) } },
    orderBy: { updatedAt: 'asc' },
    select: { id: true, name: true, company: true, updatedAt: true },
  })
  if (stale) {
    const quiet = Math.floor((now.getTime() - stale.updatedAt.getTime()) / DAY)
    return {
      id: 'lead',
      area: 'lead',
      title: `Check in with ${stale.name}`,
      detail: [stale.company, `Quiet for ${quiet} days`].filter(Boolean).join(' · '),
      href: `/lead/${stale.id}`,
      image: null,
      done: false,
    }
  }

  const fresh = await prismaClient.callIntelLead.findFirst({
    where: { userId, outboundStatus: 'NEW' },
    orderBy: [{ mapsRating: { sort: 'desc', nulls: 'last' } }, { mapsReviewCount: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
    select: { id: true, name: true, company: true, mapsRating: true, mapsReviewCount: true, mapsCategory: true },
  })
  if (fresh) {
    const rating = fresh.mapsRating ? `${fresh.mapsRating.toFixed(1)}★${fresh.mapsReviewCount ? ` (${fresh.mapsReviewCount})` : ''}` : null
    return {
      id: 'lead',
      area: 'lead',
      title: `Reach out to ${fresh.company || fresh.name}`,
      detail: [fresh.mapsCategory, rating].filter(Boolean).join(' · ') || 'Your best new lead',
      href: `/lead/${fresh.id}`,
      image: null,
      done: false,
    }
  }

  return { id: 'lead', area: 'lead', title: 'Find 10 new leads', detail: 'Your lead list is empty', href: '/lead/intel', image: null, done: false }
}

async function projectMove(userId: string, now: Date): Promise<TodaysMove> {
  const next = await prismaClient.webinar.findFirst({
    where: { presenterId: userId, deletedAt: null, kind: 'PROJECT', startTime: { gte: now }, webinarStatus: { in: ['SCHEDULED', 'WAITING_ROOM'] } },
    orderBy: { startTime: 'asc' },
    select: { id: true, title: true, startTime: true, thumbnail: true, _count: { select: { attendances: true } } },
  })
  if (next) {
    const joined = next._count.attendances
    return {
      id: 'project',
      area: 'project',
      title: `Share “${next.title}”`,
      detail: `Starts ${inDays(next.startTime, now)} · ${joined === 0 ? 'nobody signed up yet' : `${joined} signed up`}`,
      href: `/projects/${next.id}`,
      image: next.thumbnail || null,
      done: false,
    }
  }
  return { id: 'project', area: 'project', title: 'Plan your next live session', detail: 'Nothing is coming up', href: '/projects', image: null, done: false }
}

function contentMove(day: string, platforms: string[], recentIds: Set<string>): TodaysMove {
  const linked = new Set(platforms.map((platform) => platform.toLowerCase()))
  const usable = SOCIAL_LIBRARY.filter((item) => SOCIAL_KINDS_FOR_MOVES.has(item.kind))
  const onYourChannels = usable.filter((item) => item.channels.some((channel: SocialChannel) => linked.has(channel)))
  const pool = (onYourChannels.length > 0 ? onYourChannels : usable).filter((item) => !recentIds.has(item.id))
  const candidates = pool.length > 0 ? pool : usable
  if (candidates.length === 0) {
    return { id: 'content', area: 'content', title: 'Post something today', detail: 'Pick an idea in Social', href: '/social/all', image: null, done: false }
  }
  const item = candidates[daySeed(day) % candidates.length]
  return {
    id: 'content',
    area: 'content',
    title: item.title,
    detail: item.summary,
    href: `/social/${KIND_SEGMENT[item.kind]}?item=${encodeURIComponent(item.id)}`,
    image: null,
    done: false,
  }
}

/** The first gap in the Brain, in the order a customer would hit it. Unanswered questions stay in Notifications. */
function brainMove(summary: BrainSummary | null): TodaysMove {
  const move = (title: string, detail: string, open: string): TodaysMove => ({
    id: 'brain',
    area: 'brain',
    title,
    detail,
    href: `/ai-agents/brain?open=${open}`,
    image: null,
    done: false,
  })
  if (!summary) return { id: 'brain', area: 'brain', title: 'Set up your business', detail: 'Your AI knows nothing about it yet', href: '/onboarding', image: null, done: false }
  if (summary.menu.items === 0) return move('Add what you sell', 'Your AI can’t recommend anything yet', 'sales')
  if (summary.finance.priced === 0) return move('Add your prices', 'Your AI quotes no prices yet', 'sales')
  if (!summary.contact.ready) return move('Add your phone or email', 'Customers can’t reach you through the AI', 'support')
  if (!summary.ops.hours.trim()) return move('Add your opening hours', 'Your AI can’t say when you’re open', 'ops')
  if (summary.links.platforms.length === 0) return move('Link your social accounts', 'Your AI can’t point people to them', 'marketing')
  if (summary.finance.keyDates === 0) return move('Add a deadline or promo', 'Give people a reason to buy now', 'finance')
  if (summary.reviews.approved === 0) return move('Ask a happy customer for a review', 'Your AI has none to quote', 'marketing')
  if (summary.docs.count === 0) return move('Add a form customers need', 'Your AI has none to share', 'support')
  return move('Teach your AI one new thing', 'A rule, a story, how you work', 'memory')
}

async function pickMoves(userId: string, day: string, now: Date, timeZone: string, recentContent: Set<string>): Promise<TodaysMove[]> {
  const business = await getCreatorBusiness(userId)
  // loadBrainSummary redirects without a business, so only call it when there is one
  const summary = business ? await loadBrainSummary().catch(() => null) : null
  const [lead, project] = await Promise.all([leadMove(userId, now, timeZone), projectMove(userId, now)])
  return [lead, project, contentMove(day, summary?.links.platforms ?? [], recentContent), brainMove(summary)]
}

/* ------------------------------------------------------------------ storage */

function parseMoves(value: Prisma.JsonValue): TodaysMove[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
    const move = raw as Record<string, unknown>
    if (typeof move.id !== 'string' || typeof move.title !== 'string') return []
    const area = MOVE_AREAS.includes(move.area as MoveArea) ? (move.area as MoveArea) : 'own'
    return [
      {
        id: move.id,
        area,
        title: move.title,
        detail: typeof move.detail === 'string' ? move.detail : '',
        href: typeof move.href === 'string' && move.href.startsWith('/') ? move.href : null,
        image: typeof move.image === 'string' ? move.image : null,
        done: move.done === true,
      },
    ]
  })
}

const allDone = (moves: TodaysMove[]) => moves.length > 0 && moves.every((move) => move.done)

async function streakFor(userId: string, day: string, todayDone: boolean): Promise<number> {
  const earlier = await prismaClient.dailyFile.findMany({
    where: { userId, day: { lt: day } },
    orderBy: { day: 'desc' },
    take: 60,
    select: { day: true, moves: true },
  })
  let streak = todayDone ? 1 : 0
  let expected = previousDay(day)
  for (const file of earlier) {
    if (file.day !== expected || !allDone(parseMoves(file.moves))) break
    streak += 1
    expected = previousDay(expected)
  }
  return streak
}

async function toView(userId: string, file: { day: string; number: number; moves: Prisma.JsonValue }): Promise<TodaysFileView> {
  const moves = parseMoves(file.moves)
  return { day: file.day, number: file.number, dateLabel: dateLabel(file.day), moves, streak: await streakFor(userId, file.day, allDone(moves)) }
}

/** Today's file for the creator, picking the moves on the first open of their local day. */
export async function getTodaysFile(userId: string, timeZone: string): Promise<TodaysFileView> {
  const zone = isTimeZone(timeZone) ? timeZone : 'UTC'
  const now = new Date()
  const day = localDay(now, zone)

  const existing = await prismaClient.dailyFile.findUnique({ where: { userId_day: { userId, day } }, select: { day: true, number: true, moves: true } })
  if (existing) return toView(userId, existing)

  const recent = await prismaClient.dailyFile.findMany({ where: { userId }, orderBy: { day: 'desc' }, take: 7, select: { moves: true } })
  const recentContent = new Set(
    recent.flatMap((file) => parseMoves(file.moves).filter((move) => move.area === 'content' && move.href).map((move) => new URL(move.href!, 'http://x').searchParams.get('item') ?? '')),
  )
  const moves = await pickMoves(userId, day, now, zone, recentContent)
  const number = (await prismaClient.dailyFile.count({ where: { userId } })) + 1

  try {
    const created = await prismaClient.dailyFile.create({
      data: { userId, day, number, moves: moves as unknown as Prisma.InputJsonValue },
      select: { day: true, number: true, moves: true },
    })
    return toView(userId, created)
  } catch (error) {
    // two tabs opened the first file of the day at once: use the one that won
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const winner = await prismaClient.dailyFile.findUniqueOrThrow({ where: { userId_day: { userId, day } }, select: { day: true, number: true, moves: true } })
      return toView(userId, winner)
    }
    throw error
  }
}

async function updateMove(userId: string, day: string, moveId: string, change: (move: TodaysMove) => TodaysMove): Promise<TodaysFileView> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new TodaysFileInputError('Unknown day.')
  const file = await prismaClient.dailyFile.findUnique({ where: { userId_day: { userId, day } }, select: { id: true, moves: true } })
  if (!file) throw new TodaysFileInputError('That file is gone. Reload the page.')
  const moves = parseMoves(file.moves)
  if (!moves.some((move) => move.id === moveId)) throw new TodaysFileInputError('That move is gone. Reload the page.')
  const next = moves.map((move) => (move.id === moveId ? change(move) : move))
  const saved = await prismaClient.dailyFile.update({
    where: { id: file.id },
    data: { moves: next as unknown as Prisma.InputJsonValue },
    select: { day: true, number: true, moves: true },
  })
  return toView(userId, saved)
}

export function setMoveDone(userId: string, day: string, moveId: string, done: boolean): Promise<TodaysFileView> {
  return updateMove(userId, day, moveId, (move) => ({ ...move, done }))
}

/** The creator swaps a picked move for their own, written in their words (Bangla kept as typed). */
export function writeOwnMove(userId: string, day: string, moveId: string, text: string): Promise<TodaysFileView> {
  const title = text.replace(/\s+/g, ' ').trim()
  if (!title) throw new TodaysFileInputError('Write what you want to do.')
  if (title.length > TITLE_MAX) throw new TodaysFileInputError(`Keep it under ${TITLE_MAX} characters.`)
  return updateMove(userId, day, moveId, (move) => ({ ...move, area: 'own', title, detail: 'Your own move', href: null, image: null, done: false }))
}
