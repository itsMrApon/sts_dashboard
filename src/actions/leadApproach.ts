'use server'

import { revalidatePath, revalidateTag } from 'next/cache'
import { onAuthenticateUser } from '@/actions/auth'
import { APPROACH_NOTE_MAX, approachChannelLabel, isApproachChannel } from '@/lib/leads/approach'
import { stopMauticFollowUp } from '@/lib/leads/automation/followUps'
import { prismaClient } from '@/lib/prismaClient'

type Result = { ok: true } | { ok: false; error: string }

/**
 * Lead → Calendar: book, move, unbook and finish the slot to approach an approved lead. One slot
 * per lead; booking again moves it.
 */

const MAX_SLOTS_PER_SORT = 100

async function userId(): Promise<string | null> {
  const auth = await onAuthenticateUser()
  return auth.user?.id ?? null
}

function parseSlot(value: unknown): Date | null {
  if (typeof value !== 'string') return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function revalidate() {
  revalidatePath('/lead', 'layout')
  revalidateTag('lead-dashboard')
}

/**
 * The lead page's Approve: the creator studied the lead and wrote how to approach them. The lead
 * then waits in Ready to approach on the calendar. Saving again edits the plan and keeps the slot;
 * `again` (after they were approached) sends the lead back to Ready for another try.
 */
export async function approveLead(
  leadId: string,
  plan: { channel: string; priority: number; note: string; again?: boolean },
): Promise<Result> {
  const owner = await userId()
  if (!owner) return { ok: false, error: 'Sign in again' }
  if (!plan || !isApproachChannel(plan.channel)) return { ok: false, error: 'Pick how you will reach them' }
  const priority = [1, 2, 3].includes(plan.priority) ? plan.priority : 2
  // Bangla and line breaks stay as typed; only the ends are trimmed.
  const note = typeof plan.note === 'string' ? plan.note.trim().slice(0, APPROACH_NOTE_MAX) : ''
  if (note.length < 3) return { ok: false, error: 'Write what to say or offer them' }

  const lead = await prismaClient.callIntelLead.findFirst({
    where: { id: leadId, userId: owner },
    select: { id: true, approvedAt: true, approachedAt: true },
  })
  if (!lead) return { ok: false, error: 'Lead not found' }
  await prismaClient.callIntelLead.update({
    where: { id: lead.id },
    data: {
      approvedAt: lead.approvedAt && !plan.again ? lead.approvedAt : new Date(),
      approachChannel: plan.channel,
      approachPriority: priority,
      approachNote: note,
      ...(plan.again ? { approachAt: null, approachedAt: null } : {}),
    },
  })
  revalidate()
  revalidatePath(`/lead/${lead.id}`)
  return { ok: true }
}

/** Take the approval back: off the calendar. The plan is kept so approving again starts from it. */
export async function removeLeadApproval(leadId: string): Promise<Result> {
  const owner = await userId()
  if (!owner) return { ok: false, error: 'Sign in again' }
  const updated = await prismaClient.callIntelLead.updateMany({
    where: { id: leadId, userId: owner },
    data: { approvedAt: null, approachAt: null },
  })
  if (!updated.count) return { ok: false, error: 'Lead not found' }
  revalidate()
  revalidatePath(`/lead/${leadId}`)
  return { ok: true }
}

/** Book (or move) one approved lead's slot: a drag onto the week. */
export async function bookLeadApproach(leadId: string, startIso: string): Promise<Result> {
  return bookLeadApproaches([{ leadId, start: startIso }])
}

/** Book several at once: Sort's "Keep". Only the creator's approved leads are booked. */
export async function bookLeadApproaches(slots: Array<{ leadId: string; start: string }>): Promise<Result> {
  const owner = await userId()
  if (!owner) return { ok: false, error: 'Sign in again' }
  if (!Array.isArray(slots) || !slots.length) return { ok: false, error: 'Nothing to book' }
  const clean = slots
    .slice(0, MAX_SLOTS_PER_SORT)
    .map((slot) => ({ leadId: typeof slot?.leadId === 'string' ? slot.leadId : '', start: parseSlot(slot?.start) }))
    .filter((slot): slot is { leadId: string; start: Date } => Boolean(slot.leadId && slot.start))
  if (!clean.length) return { ok: false, error: 'Those times are not valid' }

  const approved = await prismaClient.callIntelLead.findMany({
    where: { userId: owner, id: { in: clean.map((slot) => slot.leadId) }, approvedAt: { not: null } },
    select: { id: true },
  })
  const allowed = new Set(approved.map((lead) => lead.id))
  const booking = clean.filter((slot) => allowed.has(slot.leadId))
  if (!booking.length) return { ok: false, error: 'Approve the lead first (on its page)' }

  await prismaClient.$transaction(
    booking.map((slot) =>
      prismaClient.callIntelLead.update({
        where: { id: slot.leadId },
        data: { approachAt: slot.start, approachedAt: null },
      }),
    ),
  )
  revalidate()
  return { ok: true }
}

/** Take the slot off the week: the lead goes back to Ready to approach. */
export async function unbookLeadApproach(leadId: string): Promise<Result> {
  const owner = await userId()
  if (!owner) return { ok: false, error: 'Sign in again' }
  const updated = await prismaClient.callIntelLead.updateMany({
    where: { id: leadId, userId: owner },
    data: { approachAt: null, approachedAt: null },
  })
  if (!updated.count) return { ok: false, error: 'Lead not found' }
  revalidate()
  return { ok: true }
}

/** The creator reached out: the slot is done, the lead moves on, and the lead's history gets a line. */
export async function markLeadApproached(leadId: string): Promise<Result> {
  const owner = await userId()
  if (!owner) return { ok: false, error: 'Sign in again' }
  const lead = await prismaClient.callIntelLead.findFirst({
    where: { id: leadId, userId: owner },
    select: { id: true, approachChannel: true, approachNote: true, outboundStatus: true, approachAt: true },
  })
  if (!lead) return { ok: false, error: 'Lead not found' }
  const now = new Date()
  await prismaClient.$transaction([
    prismaClient.callIntelLead.update({
      where: { id: lead.id },
      data: {
        approachedAt: now,
        // A slot marked done without one (from the strip) still records when it happened.
        approachAt: lead.approachAt ?? now,
        // A new approach starts a new wait for their answer.
        repliedAt: null,
        hotAt: null,
        outboundStatus: lead.outboundStatus === 'NEW' ? 'ON_PROCESS' : lead.outboundStatus,
      },
    }),
    prismaClient.leadActivity.create({
      data: {
        userId: owner,
        leadId: lead.id,
        type: 'APPROACH',
        note: [`Approached by ${approachChannelLabel(lead.approachChannel).toLowerCase()}`, lead.approachNote]
          .filter(Boolean)
          .join('\n')
          .slice(0, 500),
      },
    }),
  ])
  revalidate()
  return { ok: true }
}

export type LeadOutcome = 'WON' | 'NOT_A_FIT'

/**
 * How it ended: Won or Not a fit (the lead is done and leaves To review, the calendar and the
 * follow-ups), or null to reopen it. Follow-up emails in Mautic stop at once.
 */
export async function setLeadOutcome(leadId: string, outcome: LeadOutcome | null): Promise<Result> {
  const owner = await userId()
  if (!owner) return { ok: false, error: 'Sign in again' }
  if (outcome !== null && outcome !== 'WON' && outcome !== 'NOT_A_FIT') return { ok: false, error: 'Pick Won or Not a fit' }
  const lead = await prismaClient.callIntelLead.findFirst({
    where: { id: leadId, userId: owner },
    select: { id: true, approachedAt: true, approvedAt: true },
  })
  if (!lead) return { ok: false, error: 'Lead not found' }
  await prismaClient.callIntelLead.update({
    where: { id: lead.id },
    data: outcome
      ? { outcome, outcomeAt: new Date(), outboundStatus: 'DONE', approachAt: lead.approachedAt ? undefined : null }
      : { outcome: null, outcomeAt: null, outboundStatus: lead.approachedAt || lead.approvedAt ? 'ON_PROCESS' : 'NEW' },
  })
  if (outcome) await stopMauticFollowUp(owner, lead.id, outcome === 'WON' ? 'won' : 'not_a_fit')
  revalidate()
  revalidatePath(`/lead/${lead.id}`)
  return { ok: true }
}
