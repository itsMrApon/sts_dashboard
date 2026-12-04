import 'server-only'
import { Platform } from '@prisma/client'
import { prismaClient } from '@/lib/prismaClient'
import { readStoredMessages } from '@/lib/messages/conversationStore'
import { getPublicWizard } from '@/lib/wizard/wizardRepo'
import { pageLabel } from '@/lib/wizard/tourPages'

/**
 * Support → Results: what visitors did with one service over the last 7 days, counted from what
 * is already stored (website chats, call transcripts, form submissions) and from ServiceActivity
 * (website visits, calls started, tour steps). Everyone counted here is in Messages → Website.
 */

export const RESULTS_DAYS = 7
export type ResultsKind = 'chat' | 'speak' | 'form' | 'wizard'

export type ResultsTile = { label: string; value: string; hint?: string }
export type TourStepReach = { heading: string; reached: number; clicks: number }
export type TourResults = { slug: string; name: string; opened: number; finished: number; steps: TourStepReach[] }

export type ServiceResults = {
  kind: ResultsKind
  tiles: ResultsTile[]
  /** One number per day, oldest first (today last). */
  trend: number[]
  trendLabel: string
  /** Tours only: how far visitors got, step by step. */
  tours?: TourResults[]
  /** Something to fix, e.g. form emails that did not go out. */
  warning?: string
  /** People to see in Messages → Website. */
  inMessages: number
}

type Business = { workspaceId: string; userId: string; roomName: string }

/** Keys of conversations that are not website visitors. */
const OTHER_CHANNELS = ['whatsapp:', 'instagram:', 'email:', 'offer:', 'assistant:']

function startOfDay(date: Date) {
  const day = new Date(date)
  day.setHours(0, 0, 0, 0)
  return day
}

function windowStart() {
  const start = startOfDay(new Date())
  start.setDate(start.getDate() - (RESULTS_DAYS - 1))
  return start
}

/** Counts per day for the last 7 days, oldest first. */
function perDay(dates: Date[], since: Date): number[] {
  const counts = new Array<number>(RESULTS_DAYS).fill(0)
  for (const date of dates) {
    const index = Math.floor((startOfDay(date).getTime() - since.getTime()) / 86_400_000)
    if (index >= 0 && index < RESULTS_DAYS) counts[index] += 1
  }
  return counts
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`
const percent = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '—')

async function activity(workspaceId: string, since: Date, service: string, kinds: string[]) {
  return prismaClient.serviceActivity.findMany({
    where: { workspaceId, service, kind: { in: kinds }, createdAt: { gte: since } },
    select: { kind: true, visitorId: true, ref: true, createdAt: true },
    take: 5000,
  })
}

const distinctVisitors = (rows: { visitorId: string | null }[]) => new Set(rows.map((row) => row.visitorId).filter(Boolean)).size

/** Visits to your website with the SDK (one per SDK session). */
async function websiteVisits(workspaceId: string, since: Date) {
  return distinctVisitors(await activity(workspaceId, since, 'site', ['visit']))
}

async function websiteConversations(business: Business, since: Date) {
  const rows = await prismaClient.messageConversation.findMany({
    where: {
      channel: { roomName: business.roomName, platform: Platform.WEB },
      updatedAt: { gte: since },
      NOT: OTHER_CHANNELS.map((prefix) => ({ externalId: { startsWith: prefix } })),
    },
    select: { externalId: true, messages: true, createdAt: true },
    take: 1000,
  })
  return rows.map((row) => ({ ...row, stored: readStoredMessages(row.messages) }))
}

async function chatResults(business: Business, since: Date): Promise<ServiceResults> {
  const [conversations, visits] = await Promise.all([websiteConversations(business, since), websiteVisits(business.workspaceId, since)])
  const sinceIso = since.toISOString()
  const chats = conversations.filter((c) => c.stored.some((m) => m.role === 'user' && !m.call && !m.form && (m.timestamp ?? '') >= sinceIso))
  const answered = chats.filter((c) => c.stored.some((m) => m.role === 'assistant' && !m.from)).length
  const waiting = chats.filter((c) => {
    const last = c.stored[c.stored.length - 1]
    return last?.role === 'user' && !last.call
  }).length
  const firstMessageAt = chats.map((c) => new Date(c.stored.find((m) => m.role === 'user' && !m.call && !m.form)?.timestamp ?? c.createdAt))
  return {
    kind: 'chat',
    tiles: [
      { label: 'Chats', value: String(chats.length), hint: 'Visitors who wrote to your AI' },
      { label: 'Answered by AI', value: percent(answered, chats.length), hint: plural(answered, 'chat') },
      { label: 'Waiting for you', value: String(waiting), hint: 'Their last message has no answer' },
      { label: 'Wrote to you', value: percent(chats.length, visits), hint: `Of ${plural(visits, 'website visit')}` },
    ],
    trend: perDay(firstMessageAt, since),
    trendLabel: 'Chats per day',
    inMessages: chats.length,
  }
}

async function speakResults(business: Business, since: Date): Promise<ServiceResults> {
  const [calls, starts] = await Promise.all([
    prismaClient.callTranscript.findMany({
      where: { userId: business.userId, roomName: { startsWith: `${business.roomName}-v` }, createdAt: { gte: since } },
      select: { duration: true, outcome: true, createdAt: true },
      take: 2000,
    }),
    activity(business.workspaceId, since, 'voice', ['start']),
  ])
  const talked = calls.reduce((sum, call) => sum + (call.duration || 0), 0)
  const average = calls.length ? Math.round(talked / calls.length) : 0
  const outcomes = new Map<string, number>()
  for (const call of calls) if (call.outcome) outcomes.set(call.outcome, (outcomes.get(call.outcome) ?? 0) + 1)
  const top = [...outcomes.entries()].sort((a, b) => b[1] - a[1])[0]
  return {
    kind: 'speak',
    tiles: [
      { label: 'Calls', value: String(calls.length), hint: 'Finished, with a transcript' },
      { label: 'Average call', value: average ? `${Math.floor(average / 60)}:${String(average % 60).padStart(2, '0')}` : '—', hint: 'Minutes' },
      { label: 'Most common result', value: top ? top[0].replace(/_/g, ' ') : '—', hint: top ? plural(top[1], 'call') : 'No calls yet' },
      { label: 'Calls started', value: String(starts.length), hint: 'Including ones that dropped' },
    ],
    trend: perDay(calls.map((call) => call.createdAt), since),
    trendLabel: 'Calls per day',
    inMessages: calls.length,
  }
}

async function formResults(business: Business, since: Date): Promise<ServiceResults> {
  const [sent, visits] = await Promise.all([
    prismaClient.formSubmission.findMany({
      where: { workspaceId: business.workspaceId, source: 'sdk', createdAt: { gte: since } },
      select: { fields: true, createdAt: true },
      take: 2000,
    }),
    websiteVisits(business.workspaceId, since),
  ])
  const notEmailed = sent.filter((row) => (row.fields as { delivered?: unknown } | null)?.delivered === false).length
  return {
    kind: 'form',
    tiles: [
      { label: 'Forms sent', value: String(sent.length), hint: 'Leads with their answers' },
      { label: 'Website visits', value: String(visits), hint: 'Visitors with the SDK' },
      { label: 'Visitors who sent it', value: percent(Math.min(sent.length, visits), visits) },
      { label: 'Email copy missing', value: String(notEmailed), hint: 'Still in Messages' },
    ],
    trend: perDay(sent.map((row) => row.createdAt), since),
    trendLabel: 'Forms per day',
    warning: notEmailed ? `${plural(notEmailed, 'form')} didn't reach your email. They're safe in Messages; check Integrations → Email.` : undefined,
    inMessages: sent.length,
  }
}

async function wizardResults(business: Business, since: Date): Promise<ServiceResults> {
  const rows = await activity(business.workspaceId, since, 'wizard', ['open', 'start', 'step', 'finish', 'click'])
  const slugOf = (ref: string | null) => (ref ?? '').split(':')[0]
  const bySlug = new Map<string, typeof rows>()
  for (const row of rows) {
    const slug = slugOf(row.ref)
    if (!slug) continue
    bySlug.set(slug, [...(bySlug.get(slug) ?? []), row])
  }

  const tours: TourResults[] = []
  for (const [slug, events] of [...bySlug.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 5)) {
    const [wizard, row] = await Promise.all([
      getPublicWizard(slug, business.userId).catch(() => null),
      prismaClient.voiceWizard.findUnique({ where: { slug }, select: { pagePath: true, webinarId: true } }),
    ])
    // Website tours only (a project's tour plays in its room).
    if (!wizard || !row || row.webinarId) continue
    const visitorsFor = (kind: string, ref?: string) =>
      distinctVisitors(events.filter((event) => event.kind === kind && (ref === undefined || event.ref === ref)))
    tours.push({
      slug,
      name: pageLabel(row.pagePath),
      opened: distinctVisitors(events.filter((event) => event.kind === 'open' || event.kind === 'start')),
      finished: visitorsFor('finish'),
      steps: wizard.steps.map((step) => ({
        heading: step.heading || 'Untitled step',
        reached: visitorsFor('step', `${slug}:${step.id}`),
        clicks: events.filter((event) => event.kind === 'click' && event.ref === `${slug}:${step.id}`).length,
      })),
    })
  }

  const opened = tours.reduce((sum, tour) => sum + tour.opened, 0)
  const finished = tours.reduce((sum, tour) => sum + tour.finished, 0)
  const clicks = rows.filter((row) => row.kind === 'click').length
  const opens = rows.filter((row) => row.kind === 'open' || row.kind === 'start')
  return {
    kind: 'wizard',
    tiles: [
      { label: 'Tours started', value: String(opened), hint: 'Visitors' },
      { label: 'Finished', value: percent(finished, opened), hint: plural(finished, 'visitor') },
      { label: 'Button clicks', value: String(clicks), hint: 'On a step’s button' },
      { label: 'Steps played', value: String(rows.filter((row) => row.kind === 'step').length) },
    ],
    trend: perDay(opens.map((row) => row.createdAt), since),
    trendLabel: 'Tours per day',
    tours,
    inMessages: 0,
  }
}

export async function loadServiceResults(business: Business, kind: ResultsKind): Promise<ServiceResults> {
  const since = windowStart()
  if (kind === 'chat') return chatResults(business, since)
  if (kind === 'speak') return speakResults(business, since)
  if (kind === 'form') return formResults(business, since)
  return wizardResults(business, since)
}
