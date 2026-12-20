import 'server-only'
import { Prisma } from '@prisma/client'
import { loadBrainSummary, type BrainSummary } from '@/app/(protectedRoutes)/ai-agents/brain/_lib/loadBrainSummary'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { APPROACH_SLOT_MINUTES } from '@/lib/leads/approach'
import { loadAutomationRules } from '@/lib/leads/automation/rulesStore'
import { isTimeZone } from '@/lib/operator/schedules'
import { prismaClient } from '@/lib/prismaClient'
import { KIND_SEGMENT, SOCIAL_LIBRARY, type SocialChannel } from '@/lib/social/library'

/**
 * Today's File on /home: four cards, each a short to-do list with a link per task.
 *
 * A new creator first gets the "start" file: getting to know the app (teach the AI, set up the
 * website services, connect channels, get customers). Ticked steps drop out of the next day's
 * file; once every step is done, the creator gets a daily file instead: leads to reach, projects
 * to share, content to post and gaps in the Brain, picked once per local day from data the app
 * already has and stored, so the lists stay the same all day and the ticks survive reloads.
 */

export const CARD_ICONS = ['lead', 'project', 'content', 'brain', 'website', 'channels', 'grow'] as const
export type CardIcon = (typeof CARD_ICONS)[number]

export type FileTask = {
  /** Unique within its card. */
  id: string
  title: string
  /** Where the creator does it (an app path). */
  href: string | null
  done: boolean
}

export type FileCard = { id: string; icon: CardIcon; title: string; tasks: FileTask[] }

export type FileKind = 'start' | 'daily'

export type TodaysFileView = {
  day: string
  number: number
  /** "Wed 3 Dec". */
  dateLabel: string
  kind: FileKind
  cards: FileCard[]
  /** Days in a row with every task done, today included once it is. */
  streak: number
}

export class TodaysFileInputError extends Error {}

const DAY = 86_400_000
const PER_CARD = 3
const SOCIAL_KINDS_FOR_MOVES = new Set(['prompt', 'skill', 'workflow'])
export const TASK_ID = /^[a-z0-9-]{1,40}$/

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

/* ------------------------------------------------------------------ getting started */

const task = (id: string, title: string, href: string): FileTask => ({ id, title, href, done: false })

/** The first file(s) a new creator sees: a tour of the app, one area per card. */
const START_CARDS: FileCard[] = [
  {
    id: 'ai',
    icon: 'brain',
    title: 'Teach your AI',
    tasks: [
      task('about', 'Tell your AI about your business', '/ai-agents/brain'),
      task('sell', 'Add what you sell and its prices', '/ai-agents/brain?open=sales'),
      task('contact', 'Add your phone or email', '/ai-agents/brain?open=support'),
      task('hours', 'Add your opening hours', '/ai-agents/brain?open=ops'),
    ],
  },
  {
    id: 'website',
    icon: 'website',
    title: 'Your website',
    tasks: [
      task('chat', 'Set up website chat', '/services/chat'),
      task('voice', 'Set up the voice assistant', '/services/speak'),
      task('form', 'Set up your lead form', '/services/form'),
      task('tour', 'Make a tour of your website', '/services/wizard'),
      task('install', 'Add them to your website', '/services/connection'),
    ],
  },
  {
    id: 'connect',
    icon: 'channels',
    title: 'Connect',
    tasks: [
      task('whatsapp', 'Connect WhatsApp', '/integrations/whatsapp'),
      task('email', 'Connect your email', '/integrations/email'),
      task('google', 'Connect Google', '/integrations/google'),
      task('social', 'Link your social accounts', '/ai-agents/brain?open=marketing'),
    ],
  },
  {
    id: 'grow',
    icon: 'grow',
    title: 'Get customers',
    tasks: [
      task('project', 'Create your first project', '/projects'),
      task('leads', 'Find your first leads', '/lead/intel'),
      task('post', 'Pick a post idea in Social', '/social/all'),
      task('assistants', 'Meet your AI assistants', '/ai-agents/assistants'),
    ],
  },
]

/** The start steps not ticked in any earlier start file; empty once the creator has done them all. */
function remainingStart(earlier: StoredFile[]): FileCard[] {
  const done = new Set(
    earlier.filter((file) => file.kind === 'start').flatMap((file) => file.cards.flatMap((card) => card.tasks.filter((t) => t.done).map((t) => `${card.id}/${t.id}`))),
  )
  return START_CARDS.map((card) => ({ ...card, tasks: card.tasks.filter((t) => !done.has(`${card.id}/${t.id}`)) })).filter((card) => card.tasks.length > 0)
}

/* ------------------------------------------------------------------ the daily file */

/**
 * The day's lead work, in the order of the approach flow: leads booked for today, missed slots to
 * rebook, follow-ups that are due, then the best leads still to study and approve. A lead is never
 * "reached out to" from here before it is approved: that is how pitching before asking starts.
 */
async function leadCard(userId: string, now: Date, timeZone: string): Promise<FileCard> {
  const tasks: FileTask[] = []
  const seen = new Set<string>()
  const add = (id: string, title: string, href: string) => {
    if (seen.has(id) || tasks.length >= PER_CARD) return
    seen.add(id)
    tasks.push(task(`lead-${tasks.length + 1}`, title, href))
  }
  const name = (lead: { name: string; company: string | null }) => lead.company || lead.name
  const endOfDay = endOfLocalDay(now, timeZone)
  const startOfDay = new Date(endOfDay.getTime() - DAY)
  const at = (date: Date) => new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(date)
  const open = { approachedAt: null, outcome: null }

  const [booked, missed] = await Promise.all([
    prismaClient.callIntelLead.findMany({
      where: { userId, ...open, approachAt: { gte: new Date(now.getTime() - APPROACH_SLOT_MINUTES * 60_000), lt: endOfDay } },
      orderBy: { approachAt: 'asc' },
      take: PER_CARD,
      select: { id: true, name: true, company: true, approachAt: true },
    }),
    prismaClient.callIntelLead.findMany({
      where: { userId, ...open, approachAt: { gte: new Date(startOfDay.getTime() - 7 * DAY), lt: new Date(now.getTime() - APPROACH_SLOT_MINUTES * 60_000) } },
      orderBy: { approachAt: 'desc' },
      take: PER_CARD,
      select: { id: true, name: true, company: true },
    }),
  ])
  for (const lead of booked) if (lead.approachAt) add(lead.id, `Approach ${name(lead)} at ${at(lead.approachAt)}`, `/lead/${lead.id}`)
  for (const lead of missed) add(lead.id, `Rebook ${name(lead)}`, '/lead/calendar')

  if (tasks.length < PER_CARD) {
    const due = await prismaClient.callIntelLead.findMany({
      where: { userId, outcome: null, outboundStatus: { not: 'DONE' }, nextFollowUpAt: { lte: endOfDay } },
      orderBy: { nextFollowUpAt: 'asc' },
      take: PER_CARD,
      select: { id: true, name: true, company: true },
    })
    for (const lead of due) add(lead.id, `Follow up with ${name(lead)}`, `/lead/${lead.id}`)
  }

  if (tasks.length < PER_CARD) {
    // the best-fitting leads nobody has approved yet: study them, then approve or skip
    const { shortlist } = await loadAutomationRules(userId)
    const toStudy = await prismaClient.callIntelLead.findMany({
      where: {
        userId,
        approvedAt: null,
        outcome: null,
        outboundStatus: { not: 'DONE' },
        webResearchJson: { path: ['playbookScore', 'overallScore'], gte: shortlist.minFit },
      },
      orderBy: { updatedAt: 'desc' },
      take: PER_CARD,
      select: { id: true, name: true, company: true },
    })
    for (const lead of toStudy) add(lead.id, `Study ${name(lead)}, then approve or skip`, `/lead/${lead.id}`)
  }

  if (tasks.length === 0) tasks.push(task('lead-find', 'Find 10 new leads', '/lead/intel'))
  return { id: 'lead', icon: 'lead', title: 'Leads', tasks }
}

async function projectCard(userId: string, now: Date): Promise<FileCard> {
  const upcoming = await prismaClient.webinar.findMany({
    where: { presenterId: userId, deletedAt: null, kind: 'PROJECT', startTime: { gte: now }, webinarStatus: { in: ['SCHEDULED', 'WAITING_ROOM'] } },
    orderBy: { startTime: 'asc' },
    take: PER_CARD - 1,
    select: { id: true, title: true },
  })
  const tasks = upcoming.map((project, index) => task(`project-${index + 1}`, `Share “${project.title}”`, `/projects/${project.id}`))
  if (tasks.length === 0) tasks.push(task('project-plan', 'Plan your next live session', '/projects'))
  tasks.push(task('project-questions', 'Answer questions from your rooms', '/projects/questions'))
  return { id: 'project', icon: 'project', title: 'Projects', tasks }
}

function contentCard(day: string, platforms: string[], recentIds: Set<string>): FileCard {
  const linked = new Set(platforms.map((platform) => platform.toLowerCase()))
  const usable = SOCIAL_LIBRARY.filter((item) => SOCIAL_KINDS_FOR_MOVES.has(item.kind))
  const onYourChannels = usable.filter((item) => item.channels.some((channel: SocialChannel) => linked.has(channel)))
  const pool = (onYourChannels.length > 0 ? onYourChannels : usable).filter((item) => !recentIds.has(item.id))
  const candidates = pool.length >= PER_CARD ? pool : usable
  const tasks: FileTask[] = []
  if (candidates.length > 0) {
    const start = daySeed(day) % candidates.length
    for (let index = 0; index < Math.min(PER_CARD, candidates.length); index += 1) {
      const item = candidates[(start + index) % candidates.length]
      tasks.push(task(`content-${index + 1}`, item.title, `/social/${KIND_SEGMENT[item.kind]}?item=${encodeURIComponent(item.id)}`))
    }
  }
  if (tasks.length === 0) tasks.push(task('content-post', 'Post something today', '/social/all'))
  return { id: 'content', icon: 'content', title: 'Content', tasks }
}

/** The first gaps in the Brain, in the order a customer would hit them. Unanswered questions stay in Notifications. */
function brainCard(summary: BrainSummary | null): FileCard {
  const card = (tasks: FileTask[]): FileCard => ({ id: 'brain', icon: 'brain', title: 'Your AI', tasks })
  if (!summary) return card([task('brain-setup', 'Set up your business', '/onboarding')])
  const gaps: [boolean, string, string, string][] = [
    [summary.menu.items === 0, 'brain-sell', 'Add what you sell', 'sales'],
    [summary.finance.priced === 0, 'brain-prices', 'Add your prices', 'sales'],
    [!summary.contact.ready, 'brain-contact', 'Add your phone or email', 'support'],
    [!summary.ops.hours.trim(), 'brain-hours', 'Add your opening hours', 'ops'],
    [summary.links.platforms.length === 0, 'brain-social', 'Link your social accounts', 'marketing'],
    [summary.finance.keyDates === 0, 'brain-dates', 'Add a deadline or promo', 'finance'],
    [summary.reviews.approved === 0, 'brain-review', 'Ask a happy customer for a review', 'marketing'],
    [summary.docs.count === 0, 'brain-docs', 'Add a form customers need', 'support'],
  ]
  const tasks = gaps
    .filter(([missing]) => missing)
    .slice(0, PER_CARD)
    .map(([, id, title, open]) => task(id, title, `/ai-agents/brain?open=${open}`))
  if (tasks.length < PER_CARD) tasks.push(task('brain-teach', 'Teach your AI one new thing', '/ai-agents/brain?open=memory'))
  return card(tasks)
}

async function dailyCards(userId: string, day: string, now: Date, timeZone: string, recentContent: Set<string>): Promise<FileCard[]> {
  const business = await getCreatorBusiness(userId)
  // loadBrainSummary redirects without a business, so only call it when there is one
  const summary = business ? await loadBrainSummary().catch(() => null) : null
  const [lead, project] = await Promise.all([leadCard(userId, now, timeZone), projectCard(userId, now)])
  return [lead, project, contentCard(day, summary?.links.platforms ?? [], recentContent), brainCard(summary)]
}

/* ------------------------------------------------------------------ storage */

/** What DailyFile.moves holds: `{ kind, cards }`. Files from before the lists were one move per card. */
type StoredFile = { kind: FileKind; cards: FileCard[] }

const LEGACY_ICON: Record<string, CardIcon> = { lead: 'lead', project: 'project', content: 'content', brain: 'brain' }
const LEGACY_TITLE: Record<string, string> = { lead: 'Leads', project: 'Projects', content: 'Content', brain: 'Your AI' }

function parseTask(raw: unknown): FileTask[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
  const t = raw as Record<string, unknown>
  if (typeof t.id !== 'string' || typeof t.title !== 'string') return []
  return [{ id: t.id, title: t.title, href: typeof t.href === 'string' && t.href.startsWith('/') ? t.href : null, done: t.done === true }]
}

function parseFile(value: Prisma.JsonValue): StoredFile {
  if (Array.isArray(value)) {
    // one move per card, from before the lists
    const cards = value.flatMap((raw): FileCard[] => {
      const [move] = parseTask(raw)
      if (!move) return []
      const area = String((raw as Record<string, unknown>).area ?? '')
      return [{ id: move.id, icon: LEGACY_ICON[area] ?? 'grow', title: LEGACY_TITLE[area] ?? 'Yours', tasks: [move] }]
    })
    return { kind: 'daily', cards }
  }
  if (!value || typeof value !== 'object') return { kind: 'daily', cards: [] }
  const file = value as Record<string, unknown>
  const cards = (Array.isArray(file.cards) ? file.cards : []).flatMap((raw): FileCard[] => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
    const card = raw as Record<string, unknown>
    if (typeof card.id !== 'string' || typeof card.title !== 'string') return []
    const icon = CARD_ICONS.includes(card.icon as CardIcon) ? (card.icon as CardIcon) : 'grow'
    return [{ id: card.id, icon, title: card.title, tasks: (Array.isArray(card.tasks) ? card.tasks : []).flatMap(parseTask) }]
  })
  return { kind: file.kind === 'start' ? 'start' : 'daily', cards }
}

const allDone = (file: StoredFile) => file.cards.length > 0 && file.cards.every((card) => card.tasks.every((t) => t.done))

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
    if (file.day !== expected || !allDone(parseFile(file.moves))) break
    streak += 1
    expected = previousDay(expected)
  }
  return streak
}

async function toView(userId: string, row: { day: string; number: number; moves: Prisma.JsonValue }): Promise<TodaysFileView> {
  const file = parseFile(row.moves)
  return { day: row.day, number: row.number, dateLabel: dateLabel(row.day), kind: file.kind, cards: file.cards, streak: await streakFor(userId, row.day, allDone(file)) }
}

/** Today's file for the creator, made on the first open of their local day. */
export async function getTodaysFile(userId: string, timeZone: string): Promise<TodaysFileView> {
  const zone = isTimeZone(timeZone) ? timeZone : 'UTC'
  const now = new Date()
  const day = localDay(now, zone)

  const existing = await prismaClient.dailyFile.findUnique({ where: { userId_day: { userId, day } }, select: { day: true, number: true, moves: true } })
  // A file from before the lists (one move per card) is made again as lists, under the same number.
  if (existing && !Array.isArray(existing.moves)) return toView(userId, existing)

  const earlier = (
    await prismaClient.dailyFile.findMany({ where: { userId, day: { not: day } }, orderBy: { day: 'desc' }, take: 120, select: { moves: true } })
  ).map((row) => parseFile(row.moves))
  // Getting started until every step is done; a creator who already had a daily file is past it.
  const start = earlier.some((file) => file.kind === 'daily') ? [] : remainingStart(earlier)
  let stored: StoredFile
  if (start.length > 0) stored = { kind: 'start', cards: start }
  else {
    const recentContent = new Set(
      earlier
        .slice(0, 7)
        .flatMap((file) => file.cards.filter((card) => card.icon === 'content').flatMap((card) => card.tasks))
        .flatMap((t) => (t.href ? [new URL(t.href, 'http://x').searchParams.get('item') ?? ''] : [])),
    )
    stored = { kind: 'daily', cards: await dailyCards(userId, day, now, zone, recentContent) }
  }
  if (existing) {
    const upgraded = await prismaClient.dailyFile.update({
      where: { userId_day: { userId, day } },
      data: { moves: stored as unknown as Prisma.InputJsonValue },
      select: { day: true, number: true, moves: true },
    })
    return toView(userId, upgraded)
  }
  const number = (await prismaClient.dailyFile.count({ where: { userId } })) + 1

  try {
    const created = await prismaClient.dailyFile.create({
      data: { userId, day, number, moves: stored as unknown as Prisma.InputJsonValue },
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

export async function setTaskDone(userId: string, day: string, cardId: string, taskId: string, done: boolean): Promise<TodaysFileView> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new TodaysFileInputError('Unknown day.')
  const row = await prismaClient.dailyFile.findUnique({ where: { userId_day: { userId, day } }, select: { id: true, moves: true } })
  if (!row) throw new TodaysFileInputError('That file is gone. Reload the page.')
  const file = parseFile(row.moves)
  const card = file.cards.find((c) => c.id === cardId)
  if (!card?.tasks.some((t) => t.id === taskId)) throw new TodaysFileInputError('That task is gone. Reload the page.')
  // Legacy files are saved back in the new shape.
  const next: StoredFile = {
    kind: file.kind,
    cards: file.cards.map((c) => (c.id === cardId ? { ...c, tasks: c.tasks.map((t) => (t.id === taskId ? { ...t, done } : t)) } : c)),
  }
  const saved = await prismaClient.dailyFile.update({
    where: { id: row.id },
    data: { moves: next as unknown as Prisma.InputJsonValue },
    select: { day: true, number: true, moves: true },
  })
  return toView(userId, saved)
}
