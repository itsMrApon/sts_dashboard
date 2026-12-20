import 'server-only'
import { loadMauticConnection } from '@/lib/leads/mautic/mauticClient'
import { prismaClient } from '@/lib/prismaClient'
import { type AutomationRules } from './rules'
import { loadAutomationRules } from './rulesStore'

/**
 * Lead → Automation: how many leads sit at each step (found → won), the ones worth studying (To
 * review), the ones waiting for a reply after an approach, and the rules that run by themselves.
 * Every list is scoped to the signed-in creator.
 */

export type FunnelStepId = 'found' | 'toReview' | 'ready' | 'booked' | 'waiting' | 'won' | 'notAFit'
export type FunnelStep = { id: FunnelStepId; label: string; count: number; href: string }

/** A lead worth studying: high fit from research, or matched to an offer by the AI. */
export type ReviewLead = {
  id: string
  name: string
  detail: string
  fit: number
  /** Why it is here: research scored it, or the AI matched it (its email waits in Notifications). */
  reason: 'fit' | 'match'
  at: string
}

/** A WhatsApp lead whose research waits for the creator (Approve / Not now). */
export type ResearchWaiting = {
  id: string
  name: string
  company: string | null
  email: string | null
  website: string | null
  phone: string | null
  at: string
}

export type WaitingState = 'waiting' | 'replied' | 'emailing' | 'opened' | 'stopped'
/** Approached, no outcome yet. */
export type WaitingLead = {
  id: string
  name: string
  detail: string
  channel: string | null
  approachedAt: string
  state: WaitingState
  /** When the follow-up rule acts if nothing changes (null when it won't). */
  followUpAt: string | null
  followUpRound: number
}

export type AutomationData = {
  funnel: FunnelStep[]
  toReview: ReviewLead[]
  toReviewTotal: number
  researchWaiting: ResearchWaiting[]
  waiting: WaitingLead[]
  waitingTotal: number
  rules: AutomationRules
  /** The daily Maps search area and business type (set in Lead → Import). */
  area: { location: string | null; niche: string | null }
  mauticConnected: boolean
  /** Orders started but not paid in the last two weeks (handled in Projects). */
  unpaidOrders: number
}

const FOUND_DAYS = 30
const MATCH_WINDOW_DAYS = 30
const UNPAID_DAYS = 14
const LIST_SIZE = 30
const DAY_MS = 86_400_000

/** Lead matches keep their score in the request's reason: "Fit 86/100: …". */
function fitOf(reason: string | null): number {
  const match = reason?.match(/^Fit (\d{1,3})\/100/)
  return match ? Number(match[1]) : 0
}

function scoreOf(json: unknown): number | null {
  const score = (json as { playbookScore?: { overallScore?: unknown } } | null)?.playbookScore?.overallScore
  return typeof score === 'number' && Number.isFinite(score) ? Math.round(score) : null
}

/** A lead still open to study: not approved, not finished, no outcome. */
const OPEN = { approvedAt: null, outcome: null, outboundStatus: { not: 'DONE' as const } }

export async function loadAutomationData(userId: string): Promise<AutomationData> {
  const now = Date.now()
  const rules = await loadAutomationRules(userId)
  const minFit = rules.shortlist.minFit
  const highFitWhere = {
    userId,
    ...OPEN,
    webResearchJson: { path: ['playbookScore', 'overallScore'], gte: minFit },
  }

  const [
    foundCount,
    readyCount,
    bookedCount,
    waitingCount,
    wonCount,
    notAFitCount,
    highFitLeads,
    highFitCount,
    matchRequests,
    researchRows,
    waitingRows,
    settings,
    mautic,
    unpaidOrders,
  ] = await Promise.all([
    prismaClient.callIntelLead.count({ where: { userId, createdAt: { gte: new Date(now - FOUND_DAYS * DAY_MS) } } }),
    prismaClient.callIntelLead.count({ where: { userId, approvedAt: { not: null }, approachAt: null, approachedAt: null, outcome: null } }),
    prismaClient.callIntelLead.count({ where: { userId, approvedAt: { not: null }, approachAt: { not: null }, approachedAt: null, outcome: null } }),
    prismaClient.callIntelLead.count({ where: { userId, approachedAt: { not: null }, outcome: null } }),
    prismaClient.callIntelLead.count({ where: { userId, outcome: 'WON' } }),
    prismaClient.callIntelLead.count({ where: { userId, outcome: 'NOT_A_FIT' } }),
    prismaClient.callIntelLead.findMany({
      where: highFitWhere,
      orderBy: { updatedAt: 'desc' },
      take: LIST_SIZE,
      select: { id: true, name: true, company: true, mapsCategory: true, webResearchJson: true, updatedAt: true },
    }),
    prismaClient.callIntelLead.count({ where: highFitWhere }),
    prismaClient.agentRequest.findMany({
      where: { userId, tool: 'propose_lead_match', status: 'PENDING', createdAt: { gte: new Date(now - MATCH_WINDOW_DAYS * DAY_MS) } },
      orderBy: { createdAt: 'desc' },
      select: { reason: true, input: true, createdAt: true },
      take: 100,
    }),
    prismaClient.callIntelLead.findMany({
      where: { userId, researchReview: 'WAITING' },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, name: true, company: true, email: true, website: true, phone: true, updatedAt: true },
      take: 50,
    }),
    prismaClient.callIntelLead.findMany({
      where: { userId, approachedAt: { not: null }, outcome: null },
      orderBy: { approachedAt: 'asc' },
      take: LIST_SIZE,
      select: {
        id: true,
        name: true,
        company: true,
        approachChannel: true,
        approachedAt: true,
        repliedAt: true,
        followUpRound: true,
        mauticFollowUpAt: true,
        mauticStopReason: true,
        mauticOpenedAt: true,
      },
    }),
    prismaClient.callIntelSettings.findUnique({ where: { userId }, select: { businessLocation: true, businessNiche: true } }),
    loadMauticConnection(userId),
    prismaClient.order.count({
      where: {
        userId,
        status: 'PENDING',
        createdAt: { lt: new Date(now - DAY_MS), gte: new Date(now - UNPAID_DAYS * DAY_MS) },
        contact: { OR: [{ email: { not: null } }, { phone: { not: null } }] },
      },
    }),
  ])

  // AI matches name their lead in the request's payload; keep the open ones at or above the bar.
  const matchFit = new Map<string, { fit: number; at: Date }>()
  for (const request of matchRequests) {
    const payload = (request.input as { payload?: { leadId?: unknown } } | null)?.payload
    const leadId = typeof payload?.leadId === 'string' ? payload.leadId : null
    const fit = fitOf(request.reason)
    if (!leadId || fit < minFit || (matchFit.get(leadId)?.fit ?? -1) >= fit) continue
    matchFit.set(leadId, { fit, at: request.createdAt })
  }
  const scoredIds = new Set(highFitLeads.map((lead) => lead.id))
  const matchOnlyIds = [...matchFit.keys()].filter((id) => !scoredIds.has(id))
  const matchLeads = matchOnlyIds.length
    ? await prismaClient.callIntelLead.findMany({
        where: { id: { in: matchOnlyIds }, userId, ...OPEN },
        select: { id: true, name: true, company: true, mapsCategory: true },
      })
    : []

  const toReview: ReviewLead[] = [
    ...highFitLeads.map((lead) => {
      const match = matchFit.get(lead.id)
      return {
        id: lead.id,
        name: lead.name,
        detail: [lead.company !== lead.name ? lead.company : null, lead.mapsCategory].filter(Boolean).join(' · '),
        fit: Math.max(scoreOf(lead.webResearchJson) ?? 0, match?.fit ?? 0),
        reason: match ? ('match' as const) : ('fit' as const),
        at: lead.updatedAt.toISOString(),
      }
    }),
    ...matchLeads.map((lead) => ({
      id: lead.id,
      name: lead.name,
      detail: [lead.company !== lead.name ? lead.company : null, lead.mapsCategory].filter(Boolean).join(' · '),
      fit: matchFit.get(lead.id)?.fit ?? 0,
      reason: 'match' as const,
      at: (matchFit.get(lead.id)?.at ?? new Date(now)).toISOString(),
    })),
  ].sort((a, b) => b.fit - a.fit)
  const toReviewTotal = highFitCount + matchLeads.length

  const researchWaiting: ResearchWaiting[] = researchRows.map((lead) => ({
    id: lead.id,
    name: lead.name,
    company: lead.company,
    // The stand-in address of a WhatsApp-only lead is not theirs to show.
    email: /@lead\.invalid$/i.test(lead.email) ? null : lead.email,
    website: lead.website,
    phone: lead.phone,
    at: lead.updatedAt.toISOString(),
  }))

  const waiting: WaitingLead[] = waitingRows.flatMap((lead) => {
    if (!lead.approachedAt) return []
    const emailing = Boolean(lead.mauticFollowUpAt && !lead.mauticStopReason)
    const state: WaitingState = lead.repliedAt
      ? 'replied'
      : emailing
        ? lead.mauticOpenedAt
          ? 'opened'
          : 'emailing'
        : lead.mauticFollowUpAt
          ? 'stopped'
          : 'waiting'
    // The follow-up rule acts after the wait, unless they replied or the emails already run.
    const rule = rules.followUp
    const canFollowUp = rule.on && state === 'waiting' && (lead.followUpRound < rule.maxRounds || (!lead.mauticFollowUpAt && mautic && rule.mauticCampaignId))
    return [
      {
        id: lead.id,
        name: lead.name,
        detail: lead.company && lead.company !== lead.name ? lead.company : '',
        channel: lead.approachChannel,
        approachedAt: lead.approachedAt.toISOString(),
        state,
        followUpAt: canFollowUp ? new Date(lead.approachedAt.getTime() + rule.afterDays * DAY_MS).toISOString() : null,
        followUpRound: lead.followUpRound,
      },
    ]
  })

  return {
    funnel: [
      { id: 'found', label: `Found · ${FOUND_DAYS}d`, count: foundCount, href: '/lead/list' },
      { id: 'toReview', label: 'To review', count: toReviewTotal + researchWaiting.length, href: '#to-review' },
      { id: 'ready', label: 'Ready', count: readyCount, href: '/lead/calendar' },
      { id: 'booked', label: 'Booked', count: bookedCount, href: '/lead/calendar' },
      { id: 'waiting', label: 'Waiting', count: waitingCount, href: '#waiting' },
      { id: 'won', label: 'Won', count: wonCount, href: '/lead/list' },
      { id: 'notAFit', label: 'Not a fit', count: notAFitCount, href: '/lead/list' },
    ],
    toReview,
    toReviewTotal,
    researchWaiting,
    waiting,
    waitingTotal: waitingCount,
    rules,
    area: { location: settings?.businessLocation ?? null, niche: settings?.businessNiche ?? null },
    mauticConnected: Boolean(mautic),
    unpaidOrders,
  }
}
