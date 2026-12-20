import { prismaClient } from '@/lib/prismaClient'
import { isMorningSummaryVia, type MorningSummaryVia } from '@/lib/jobs/morningSummaryVia'
import { isDeliverableEmail, sendPlainEmail } from '@/lib/email/sendEmail'
import { linkedTelegram } from '@/lib/telegram/telegramAlerts'
import { sendTelegramMessage } from '@/lib/telegram/telegramApi'
import { emailReplyAddress } from '@/lib/email/inboundEmail'
import { loadPublicOffer } from '@/lib/offers/publicOffer'
import { phoneFromAttendeeEmail } from '@/lib/offers/offerAttendance'
import {
  appendToProjectChat,
  contactByEmail,
  contactByPhone,
  parseTemplateRef,
  projectChatFor,
  templateValues,
} from '@/lib/offers/attendeeChat'
import { decryptedApiKey } from '@/lib/whatsapp/connection'
import { fillTemplate, sendTemplate } from '@/lib/whatsapp/kapso'
import { whatsAppTemplatesFor } from '@/lib/whatsapp/templates'

/** Small scheduled jobs, run by Inngest (src/inngest/functions.ts). */

const DAY_MS = 24 * 60 * 60 * 1000

/** Keeps the database small: handled webhook deliveries and finished rate-limit windows. */
export async function cleanupOldRows(now = new Date()) {
  const [deliveries, counters] = await Promise.all([
    prismaClient.webhookDelivery.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 14 * DAY_MS) } } }),
    prismaClient.rateLimitCounter.deleteMany({ where: { resetAt: { lt: new Date(now.getTime() - DAY_MS) } } }),
  ])
  return { deliveries: deliveries.count, rateLimitCounters: counters.count }
}

/** Payment requests past their expiry date can no longer be paid. */
export async function expirePaymentRequests(now = new Date()) {
  const expired = await prismaClient.paymentRequest.updateMany({
    where: { status: 'OPEN', expiresAt: { lt: now } },
    data: { status: 'EXPIRED' },
  })
  return { expired: expired.count }
}

/** Sends a reminder once per attendee, webinar and kind (recorded like a webhook delivery). */
async function claimOnce(key: string): Promise<boolean> {
  try {
    await prismaClient.webhookDelivery.create({ data: { key, source: 'reminder' } })
    return true
  } catch {
    return false
  }
}

/**
 * Project reminders about a day and about an hour before, to everyone who saved a seat: by email
 * for an email sign-up, by the creator's approved WhatsApp reminder template for a WhatsApp one.
 * Each also lands in the person's project chat. Runs every 15 minutes; each goes out once.
 */
export async function sendWebinarReminders(baseUrl: string, now = new Date()) {
  const windows = [
    { kind: '24h', from: now.getTime() + 23 * 60 * 60 * 1000, to: now.getTime() + 25 * 60 * 60 * 1000, label: 'tomorrow' },
    { kind: '1h', from: now.getTime() + 45 * 60 * 1000, to: now.getTime() + 75 * 60 * 1000, label: 'in about an hour' },
  ] as const
  let sent = 0
  for (const window of windows) {
    const webinars = await prismaClient.webinar.findMany({
      where: {
        deletedAt: null,
        slug: { not: null },
        webinarStatus: 'SCHEDULED',
        startTime: { gte: new Date(window.from), lte: new Date(window.to) },
      },
      select: { id: true, title: true, slug: true, startTime: true, presenterId: true, presenter: { select: { email: true, name: true } } },
    })
    for (const webinar of webinars) {
      const attendances = await prismaClient.attendance.findMany({
        where: { webinarId: webinar.id },
        select: { user: { select: { id: true, email: true, name: true } } },
        take: 2000,
      })
      const offer = webinar.slug ? await loadPublicOffer(webinar.slug) : null
      const link = `${baseUrl.replace(/\/+$/, '')}/live/${webinar.slug}`
      const when = webinar.startTime.toUTCString()
      const whatsApp = await whatsAppReminderSender(webinar.presenterId)
      for (const { user: attendee } of attendances) {
        const phone = phoneFromAttendeeEmail(attendee.email)
        if (!phone && !isDeliverableEmail(attendee.email)) continue
        if (phone && !whatsApp) continue
        if (!(await claimOnce(`reminder:${window.kind}:${webinar.id}:${attendee.id}`))) continue
        const name = attendee.name && attendee.name !== 'Guest' ? attendee.name.split(/\s+/)[0]! : null
        const contact = phone
          ? await contactByPhone(webinar.presenterId, phone)
          : await contactByEmail(webinar.presenterId, attendee.email)
        const chat = offer && contact ? projectChatFor(offer, contact.id) : null

        if (phone && whatsApp) {
          const content = await whatsApp
            .send(phone, { name: name ?? 'there', project: webinar.title, when: `${window.label} (${when})`, link })
            .catch((error) => {
              console.warn('[reminders] WhatsApp reminder not sent', error instanceof Error ? error.message : error)
              return null
            })
          if (!content) continue
          sent += 1
          if (chat) await appendToProjectChat(chat, [{ role: 'assistant', content, via: 'whatsapp', from: 'agent', timestamp: now.toISOString() }]).catch(() => undefined)
          continue
        }

        const subject = `Reminder: ${webinar.title} starts ${window.label}`
        const text = [name ? `Hi ${name},` : 'Hi,', '', `"${webinar.title}" starts ${window.label} (${when}).`, `Join here: ${link}`].join('\n')
        const ok = await sendPlainEmail({
          userId: webinar.presenterId,
          fromName: webinar.presenter.name,
          to: attendee.email,
          replyTo: (await emailReplyAddress(webinar.presenterId)) ?? webinar.presenter.email,
          subject,
          text,
        }).catch(() => false)
        if (!ok) continue
        sent += 1
        if (chat) await appendToProjectChat(chat, [{ role: 'assistant', content: text, subject, via: 'email', from: 'agent', timestamp: now.toISOString() }]).catch(() => undefined)
      }
    }
  }
  return { sent }
}

/** The creator's WhatsApp reminder template, ready to send; null when none is picked or connected. */
async function whatsAppReminderSender(userId: string) {
  const row = await prismaClient.whatsAppConnection.findUnique({ where: { userId }, select: { reminderTemplate: true } })
  const ref = parseTemplateRef(row?.reminderTemplate)
  const connection = ref ? await decryptedApiKey(userId) : null
  if (!ref || !connection) return null
  const template = (await whatsAppTemplatesFor(userId).catch(() => [])).find((t) => t.name === ref.name && t.language === ref.language)
  if (!template) return null
  return {
    async send(phone: string, known: { name: string; project: string; when: string; link: string }) {
      const values = templateValues(template.params, template.named, known)
      await sendTemplate({ apiKey: connection.apiKey, phoneNumberId: connection.phoneNumberId, to: phone.replace(/\D/g, ''), template, values })
      return [template.header, fillTemplate(template.body, values), template.footer].filter(Boolean).join('\n\n')
    },
  }
}


/**
 * Each morning, a short summary for the creator: new leads, today's calls, unanswered questions
 * and new reviews, with a link that opens "Call next lead". It goes where they chose in Lead →
 * Automation: email (to their account address), Telegram, or off. Not chosen yet: Telegram when it
 * is linked, as before, so nobody starts getting emails they did not ask for.
 */
export async function sendMorningSummaries(baseUrl: string, now = new Date()) {
  const [telegramUsers, chosen] = await Promise.all([
    prismaClient.telegramConnection.findMany({ where: { enabled: true, chatId: { not: null } }, select: { userId: true }, distinct: ['userId'] }),
    prismaClient.callIntelSettings.findMany({ where: { morningSummary: { not: null } }, select: { userId: true, morningSummary: true } }),
  ])
  const via = new Map<string, MorningSummaryVia>()
  for (const { userId } of telegramUsers) via.set(userId, 'telegram')
  for (const row of chosen) if (isMorningSummaryVia(row.morningSummary)) via.set(row.userId, row.morningSummary)

  const since = new Date(now.getTime() - DAY_MS)
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const home = baseUrl.replace(/\/+$/, '')
  let sent = 0
  for (const [userId, channel] of via) {
    if (channel === 'off') continue
    const [leads, briefs, questions, reviews] = await Promise.all([
      prismaClient.callIntelLead.count({ where: { userId, createdAt: { gte: since } } }),
      prismaClient.callIntelBrief.count({ where: { lead: { userId }, forDate: today } }),
      prismaClient.questionGroup.count({ where: { userId, status: 'OPEN', askedCount: { gt: 0 } } }),
      prismaClient.review.count({ where: { userId, status: 'SUBMITTED' } }),
    ])
    if (leads + briefs + questions + reviews === 0) continue
    const lines = [
      leads ? `• ${leads} new ${leads === 1 ? 'lead' : 'leads'} since yesterday` : null,
      briefs ? `• ${briefs} ${briefs === 1 ? 'call' : 'calls'} today, briefs ready` : null,
      questions ? `• ${questions} customer ${questions === 1 ? 'question' : 'questions'} your AI could not answer` : null,
      reviews ? `• ${reviews} new ${reviews === 1 ? 'review' : 'reviews'} to check` : null,
    ].filter(Boolean)
    const callUrl = `${home}/home?inbox=call-next`

    if (channel === 'telegram') {
      const telegram = await linkedTelegram(userId)
      if (!telegram) continue
      const result = await sendTelegramMessage(telegram.token, telegram.chatId, ['☀️ Good morning. Here is your day:', ...lines].join('\n'), {
        buttonUrl: { label: 'Call next lead', url: callUrl },
      }).catch(() => null)
      if (result?.ok) sent += 1
      continue
    }

    const user = await prismaClient.user.findUnique({ where: { id: userId }, select: { email: true } })
    if (!user || !isDeliverableEmail(user.email)) continue
    // From the platform's address (userId null): this is STS writing to the creator, not the creator's business.
    const ok = await sendPlainEmail({
      userId: null,
      to: user.email,
      subject: 'Your day in STS',
      fromName: 'STS',
      text: ['Good morning. Here is your day:', '', ...lines, '', `Call your next lead: ${callUrl}`, `Open STS: ${home}/home`, '', 'Change or turn off this email in Lead → Automation.'].join('\n'),
    }).catch((error: unknown) => {
      console.warn('[morning-summary] email failed', error instanceof Error ? error.message : error)
      return false
    })
    if (ok) sent += 1
  }
  return { sent }
}
