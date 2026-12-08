import 'server-only'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { isSyntheticFathomEmail } from '@/lib/fathom/client'
import { isSyntheticImportEmail } from '@/lib/leads/import/importLeadRows'
import { isSyntheticProjectEmail } from '@/lib/leads/projectLeads'
import { isSyntheticBusinessEmail } from '@/lib/leads/serperMaps'
import {
  addToMauticCampaign,
  loadMauticConnection,
  mauticEmailOptedOut,
  readMauticEvents,
  removeFromMauticCampaign,
  upsertMauticContact,
} from '@/lib/leads/mautic/mauticClient'
import { readStoredMessages } from '@/lib/messages/conversationStore'
import { prismaClient } from '@/lib/prismaClient'
import { loadAutomationRules } from './rulesStore'

/**
 * After an approach: notice a reply (Messages), follow up when there is none (Mautic campaign, or
 * back to Ready to approach), read what Mautic saw (opens, clicks, unsubscribe) and stop the
 * campaign whenever the lead is no longer waiting. Run by the follow-up job every 30 minutes;
 * every step is safe to repeat. No Next.js imports.
 */

const LEADS_PER_RUN = 100
const DAY_MS = 86_400_000

export type FollowUpSummary = {
  replied: number
  addedToMautic: number
  backToReady: number
  hot: number
  stopped: number
  errors: string[]
}

/** A stand-in address (Maps, imports, Fathom, WhatsApp or project sign-ups) is no way to email them. */
export function isPlaceholderEmail(email: string | null | undefined): boolean {
  return (
    !email ||
    isSyntheticBusinessEmail(email) ||
    isSyntheticImportEmail(email) ||
    isSyntheticFathomEmail(email) ||
    isSyntheticProjectEmail(email)
  )
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** Creators with a lead waiting after an approach, or a campaign stop still to send. */
export async function listFollowUpCreators(): Promise<string[]> {
  const rows = await prismaClient.callIntelLead.findMany({
    where: {
      OR: [
        { approachedAt: { not: null }, outcome: null, repliedAt: null },
        { mauticStopReason: { not: null }, mauticStoppedAt: null, mauticContactId: { not: null } },
      ],
    },
    distinct: ['userId'],
    select: { userId: true },
  })
  return rows.map((row) => row.userId)
}

/** The newest message they wrote (email or WhatsApp) in the business's Messages, if any. */
async function lastWordFromThem(roomName: string, email: string | null, phone: string | null): Promise<Date | null> {
  const digits = phone?.replace(/\D/g, '') ?? ''
  const keys = [
    ...(email ? [`email:${email.toLowerCase()}`] : []),
    ...(digits.length >= 8 ? [`whatsapp:${digits}`, `whatsapp:+${digits}`] : []),
  ]
  if (!keys.length) return null
  const conversations = await prismaClient.messageConversation.findMany({
    where: { channel: { roomName }, externalId: { in: keys } },
    select: { messages: true },
  })
  let latest: Date | null = null
  for (const conversation of conversations) {
    for (const stored of readStoredMessages(conversation.messages)) {
      if (stored.role !== 'user' || !stored.timestamp) continue
      const at = new Date(stored.timestamp)
      if (!Number.isNaN(at.getTime()) && (!latest || at > latest)) latest = at
    }
  }
  return latest
}

async function logEmailEvent(userId: string, leadId: string, note: string) {
  await prismaClient.leadActivity.create({ data: { userId, leadId, type: 'EMAIL_EVENT', note: note.slice(0, 500) } })
}

export async function runFollowUpsForCreator(userId: string, now = new Date()): Promise<FollowUpSummary> {
  const summary: FollowUpSummary = { replied: 0, addedToMautic: 0, backToReady: 0, hot: 0, stopped: 0, errors: [] }
  const [rules, business, mautic] = await Promise.all([
    loadAutomationRules(userId),
    getCreatorBusiness(userId),
    loadMauticConnection(userId),
  ])

  const leads = await prismaClient.callIntelLead.findMany({
    where: {
      userId,
      OR: [
        { approachedAt: { not: null }, outcome: null },
        { mauticStopReason: { not: null }, mauticStoppedAt: null, mauticContactId: { not: null } },
      ],
    },
    orderBy: { approachedAt: 'asc' },
    take: LEADS_PER_RUN,
    select: {
      id: true,
      name: true,
      email: true,
      company: true,
      phone: true,
      website: true,
      outcome: true,
      approachedAt: true,
      repliedAt: true,
      followUpRound: true,
      emailOptOutAt: true,
      mauticContactId: true,
      mauticCampaignId: true,
      mauticFollowUpAt: true,
      mauticStopReason: true,
      mauticStoppedAt: true,
      mauticSeenUntil: true,
      activities: {
        where: { type: 'MEET_SCHEDULED' },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { createdAt: true },
      },
    },
  })

  for (const lead of leads) {
    try {
      const inCampaign = Boolean(lead.mauticContactId && lead.mauticCampaignId && lead.mauticFollowUpAt && !lead.mauticStopReason)
      let stopReason = lead.mauticStopReason
      // Moved back to Ready this run (they clicked): nothing more to do until the next approach.
      let backInReady = false

      if (lead.approachedAt && !lead.outcome) {
        // 1. Did they write back since the approach?
        if (!lead.repliedAt && business) {
          const lastWord = await lastWordFromThem(business.roomName, isPlaceholderEmail(lead.email) ? null : lead.email, lead.phone)
          if (lastWord && lastWord > lead.approachedAt) {
            await prismaClient.callIntelLead.update({
              where: { id: lead.id },
              data: { repliedAt: lastWord, ...(inCampaign ? { mauticStopReason: 'replied' } : {}) },
            })
            if (inCampaign) stopReason = 'replied'
            summary.replied++
            lead.repliedAt = lastWord
          }
        }

        // 2. A meeting booked after the approach stops the emails too.
        const booked = lead.activities[0]?.createdAt
        if (inCampaign && !stopReason && booked && booked > lead.approachedAt) {
          await prismaClient.callIntelLead.update({ where: { id: lead.id }, data: { mauticStopReason: 'booked' } })
          stopReason = 'booked'
        }

        // 3. In the campaign: read what Mautic saw.
        if (inCampaign && !stopReason && mautic && lead.mauticContactId) {
          if (await mauticEmailOptedOut(mautic, lead.mauticContactId)) {
            await prismaClient.callIntelLead.update({
              where: { id: lead.id },
              data: { emailOptOutAt: now, mauticStopReason: 'unsubscribed', mauticStoppedAt: now },
            })
            await logEmailEvent(userId, lead.id, 'Unsubscribed from follow-up emails')
            summary.stopped++
            continue
          }
          const events = await readMauticEvents(mautic, lead.mauticContactId, lead.mauticSeenUntil ?? lead.mauticFollowUpAt)
          for (const event of events) {
            const what = event.kind === 'sent' ? 'Follow-up email sent' : event.kind === 'opened' ? 'Opened a follow-up email' : 'Clicked through to your site'
            await logEmailEvent(userId, lead.id, event.label ? `${what}: ${event.label}` : what)
          }
          const clicked = events.find((event) => event.kind === 'clicked')
          const opened = [...events].reverse().find((event) => event.kind === 'opened')
          if (events.length) {
            await prismaClient.callIntelLead.update({
              where: { id: lead.id },
              data: {
                mauticSeenUntil: events[events.length - 1].at,
                ...(opened ? { mauticOpenedAt: opened.at } : {}),
                // They came to look: call them now. Back in Ready as High priority, emails stop.
                ...(clicked
                  ? {
                      hotAt: clicked.at,
                      mauticStopReason: 'clicked',
                      approachedAt: null,
                      approachAt: null,
                      approachPriority: 1,
                      followUpRound: { increment: 1 },
                    }
                  : {}),
              },
            })
            if (clicked) {
              stopReason = 'clicked'
              backInReady = true
              summary.hot++
            }
          }
        }

        // 4. No reply after the wait: follow up.
        const waited = now.getTime() - lead.approachedAt.getTime() >= rules.followUp.afterDays * DAY_MS
        const stillInCampaign = inCampaign && !stopReason
        if (rules.followUp.on && waited && !lead.repliedAt && !stillInCampaign && !backInReady) {
          const campaignId = rules.followUp.mauticCampaignId
          // One email campaign per lead; later rounds go back to Ready for a call or WhatsApp.
          const canEmail = Boolean(
            mautic && campaignId && !lead.mauticFollowUpAt && !isPlaceholderEmail(lead.email) && !lead.emailOptOutAt,
          )
          if (canEmail && mautic && campaignId) {
            const contactId = lead.mauticContactId ?? (await upsertMauticContact(mautic, lead))
            await addToMauticCampaign(mautic, campaignId, contactId)
            await prismaClient.callIntelLead.update({
              where: { id: lead.id },
              data: {
                mauticContactId: contactId,
                mauticCampaignId: campaignId,
                mauticFollowUpAt: now,
                mauticSeenUntil: now,
                mauticStopReason: null,
                mauticStoppedAt: null,
              },
            })
            await logEmailEvent(userId, lead.id, `Added to the Mautic follow-up (no reply in ${rules.followUp.afterDays} days)`)
            summary.addedToMautic++
          } else if (lead.followUpRound < rules.followUp.maxRounds) {
            // No email follow-up: back to Ready to approach for a call or WhatsApp.
            await prismaClient.callIntelLead.update({
              where: { id: lead.id },
              data: { approachedAt: null, approachAt: null, followUpRound: { increment: 1 } },
            })
            summary.backToReady++
          }
        }
      }

      // 5. Take them out of the campaign when they stopped waiting (retried until Mautic says done).
      if (stopReason && !lead.mauticStoppedAt && lead.mauticContactId && lead.mauticCampaignId && mautic) {
        await removeFromMauticCampaign(mautic, lead.mauticCampaignId, lead.mauticContactId)
        await prismaClient.callIntelLead.update({ where: { id: lead.id }, data: { mauticStoppedAt: now } })
        summary.stopped++
      }
    } catch (err) {
      summary.errors.push(`${lead.name}: ${message(err)}`)
    }
  }
  return summary
}

/** Stop the follow-up emails now (Won, Not a fit, a meeting booked): from the app, not the job. */
export async function stopMauticFollowUp(userId: string, leadId: string, reason: string): Promise<void> {
  const lead = await prismaClient.callIntelLead.findFirst({
    where: { id: leadId, userId },
    select: { mauticContactId: true, mauticCampaignId: true, mauticFollowUpAt: true, mauticStoppedAt: true },
  })
  if (!lead?.mauticFollowUpAt || lead.mauticStoppedAt || !lead.mauticContactId || !lead.mauticCampaignId) return
  await prismaClient.callIntelLead.update({ where: { id: leadId }, data: { mauticStopReason: reason.slice(0, 16) } })
  const mautic = await loadMauticConnection(userId)
  if (!mautic) return
  try {
    await removeFromMauticCampaign(mautic, lead.mauticCampaignId, lead.mauticContactId)
    await prismaClient.callIntelLead.update({ where: { id: leadId }, data: { mauticStoppedAt: new Date() } })
  } catch {
    // Mautic is down: the follow-up job retries the stop.
  }
}

/** Every creator in one pass (the job runs this every 30 minutes); one failing creator never stops the rest. */
export async function runFollowUpsForAll(now = new Date()) {
  const creators = await listFollowUpCreators()
  const totals = { creators: creators.length, replied: 0, addedToMautic: 0, backToReady: 0, hot: 0, stopped: 0, errors: [] as string[] }
  for (const userId of creators) {
    try {
      const summary = await runFollowUpsForCreator(userId, now)
      totals.replied += summary.replied
      totals.addedToMautic += summary.addedToMautic
      totals.backToReady += summary.backToReady
      totals.hot += summary.hot
      totals.stopped += summary.stopped
      totals.errors.push(...summary.errors.map((error) => `${userId}: ${error}`))
    } catch (err) {
      totals.errors.push(`${userId}: ${message(err)}`)
    }
  }
  return totals
}
