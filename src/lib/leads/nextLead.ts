import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import { APPROACH_SLOT_MINUTES } from '@/lib/leads/approach'
import { loadAutomationRules } from '@/lib/leads/automation/rulesStore'

/**
 * "Call next lead" (Notifications): the one lead to work on now, in the order of the approach flow
 * (the same as Home's Leads card): a call booked for now or later today, a missed slot from the
 * last week, a follow-up that is due, an approved lead nobody has approached, then the best-fitting
 * lead still to study. Past those, any open lead with a phone number. Leads the creator already
 * went through this session are skipped, so tapping again moves on.
 */

export type NextLeadReason = 'booked' | 'missed' | 'follow-up' | 'approved' | 'study' | 'open'
export type NextLead = { kind: 'lead'; leadId: string; reason: NextLeadReason } | { kind: 'setup' } | { kind: 'none' }

const DAY = 24 * 60 * 60 * 1000

function endOfLocalDay(now: Date, timeZone: string): Date {
  // The local clock's hours and minutes now, then forward to midnight.
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' })
    .formatToParts(now)
    .reduce<Record<string, number>>((acc, part) => (part.type === 'literal' ? acc : { ...acc, [part.type]: Number(part.value) }), {})
  const elapsed = ((parts.hour ?? 0) * 3600 + (parts.minute ?? 0) * 60 + (parts.second ?? 0)) * 1000
  return new Date(now.getTime() - elapsed + DAY)
}

export async function pickNextLead(userId: string, options: { timeZone: string; skip: string[]; now?: Date }): Promise<NextLead> {
  const now = options.now ?? new Date()
  const total = await prismaClient.callIntelLead.count({ where: { userId } })
  if (total === 0) return { kind: 'setup' }

  const skip = options.skip.length ? { id: { notIn: options.skip } } : {}
  const open = { userId, ...skip, approachedAt: null, outcome: null }
  const slotStart = new Date(now.getTime() - APPROACH_SLOT_MINUTES * 60_000)
  const endOfDay = endOfLocalDay(now, options.timeZone)
  const first = async (reason: NextLeadReason, query: Parameters<typeof prismaClient.callIntelLead.findFirst>[0]) => {
    const row = await prismaClient.callIntelLead.findFirst({ ...query, select: { id: true } })
    return row ? ({ kind: 'lead', leadId: row.id, reason } as const) : null
  }

  const found =
    (await first('booked', { where: { ...open, approachAt: { gte: slotStart, lt: endOfDay } }, orderBy: { approachAt: 'asc' } })) ??
    (await first('missed', { where: { ...open, approachAt: { gte: new Date(now.getTime() - 7 * DAY), lt: slotStart } }, orderBy: { approachAt: 'desc' } })) ??
    (await first('follow-up', {
      where: { userId, ...skip, outcome: null, outboundStatus: { not: 'DONE' }, nextFollowUpAt: { lte: endOfDay } },
      orderBy: { nextFollowUpAt: 'asc' },
    })) ??
    (await first('approved', { where: { ...open, approvedAt: { not: null }, approachAt: null, phone: { not: null } }, orderBy: { approvedAt: 'asc' } }))
  if (found) return found

  const { shortlist } = await loadAutomationRules(userId)
  return (
    (await first('study', {
      where: {
        ...open,
        approvedAt: null,
        outboundStatus: { not: 'DONE' },
        phone: { not: null },
        webResearchJson: { path: ['playbookScore', 'overallScore'], gte: shortlist.minFit },
      },
      orderBy: { updatedAt: 'desc' },
    })) ??
    (await first('open', { where: { ...open, outboundStatus: { not: 'DONE' }, phone: { not: null } }, orderBy: { createdAt: 'desc' } })) ?? { kind: 'none' }
  )
}
