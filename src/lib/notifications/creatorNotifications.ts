import 'server-only'
import { AGENT_ACTION_LABEL, EDITABLE_EMAIL_TOOLS } from '@/lib/agentBridge/actionLabels'
import { loadPendingRequests, loadToolGrants } from '@/lib/agentBridge/bridge'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { getWebsiteConnection } from '@/lib/embed/websiteConnection'
import { listSchedules, type ScheduleView } from '@/lib/operator/schedules'
import { prismaClient } from '@/lib/prismaClient'
import { whatsAppAiState, type WhatsAppAiState } from '@/lib/whatsapp/connection'

/**
 * What the STS button tells a creator: what needs them (approvals, drafts, reviews, questions, setup),
 * what is coming up (webinars about to start or live) and what happened lately (sales, leads, forms).
 * Read-only: every action goes through the existing server actions.
 */

export type NotificationIcon = 'draft' | 'review' | 'question' | 'memory' | 'website' | 'live' | 'calendar' | 'sale' | 'lead' | 'form' | 'schedule'
export type NotificationSection = 'needs' | 'soon' | 'new'

export type CreatorNotification = {
  /** Stable across loads, e.g. "order:<id>", so the client can tell what is new since it last looked. */
  id: string
  section: NotificationSection
  icon: NotificationIcon
  title: string
  detail?: string
  /** ISO. For "soon" items, when it starts. */
  at: string
  href?: string
  /** Opens the Messages panel instead of a page. */
  opensMessages?: boolean
  /** With opensMessages: the conversation to open. */
  threadId?: string
}

/** A lead match: the email the AI drafted, editable before the creator approves it. */
export type EmailApproval = {
  id: string
  to: string
  offer: string
  why: string
  subject: string
  body: string
  agent: string
  at: string
}

/** Any other change the agent asked for (website services, assistants, connections…). */
export type ChangeApproval = { id: string; title: string; detail?: string; preview?: string; agent: string; at: string }

/** A kind of change the creator said "Always allow" to: the agent makes it without asking. */
export type AlwaysAllowed = { id: string; label: string }

export type CreatorNotifications = {
  items: CreatorNotification[]
  emailApprovals: EmailApproval[]
  changeApprovals: ChangeApproval[]
  /** Not counted as needing them: listed at the bottom so one can be taken back. */
  alwaysAllowed: AlwaysAllowed[]
  /** Jobs set with /ai ("every weekday at 8…"), with Run now / Pause / Stop in the panel. */
  schedules: ScheduleView[]
  /** Items in "Needs you", approvals included: they stay until handled. */
  needsCount: number
  subscribed: boolean
  /** The AI on WhatsApp (the dot on the STS button); null when WhatsApp is not connected. */
  whatsAppAi: WhatsAppAiState | null
}

const CLIENT_LABEL: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', cursor: 'Cursor', app: 'STS AI' }
const RECENT_DAYS = 7
const SOON_HOURS = 48

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
const money = (cents: number, currency: string) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase(), maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100)
const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {})
const text = (value: unknown) => (typeof value === 'string' ? value : value == null ? '' : String(value))

/** A one-line preview of a change: its new value, an answer, or the message. */
function previewOf(display: Record<string, unknown>): string | undefined {
  const value = display.after ?? display.answer ?? display.reply ?? display.message ?? display.greeting
  const line = text(value).trim()
  return line ? line.slice(0, 240) : undefined
}

/** The first field whose key looks like `pattern`, from a form submission's free-form fields. */
function field(fields: Record<string, unknown>, pattern: RegExp): string {
  const key = Object.keys(fields).find((k) => pattern.test(k))
  return key ? text(fields[key]).trim().slice(0, 80) : ''
}

export async function loadCreatorNotifications(userId: string): Promise<CreatorNotifications> {
  const business = await getCreatorBusiness(userId)
  const now = Date.now()
  const since = new Date(now - RECENT_DAYS * 24 * 60 * 60 * 1000)

  // WhatsApp chats the creator holds (the AI handed over, or they took it) with something new in
  // them lately. A held chat stays theirs until they hand it back, so there is no time limit on
  // the hold itself: a customer writing hours later still needs them.
  const heldWhatsApp = business
    ? prismaClient.messageConversation.findMany({
        where: {
          channel: { roomName: business.roomName },
          externalId: { startsWith: 'whatsapp:' },
          aiPausedAt: { not: null },
          updatedAt: { gte: since },
        },
        orderBy: { updatedAt: 'desc' },
        select: { id: true, externalId: true, messages: true, aiPausedAt: true },
        take: 10,
      })
    : Promise.resolve([])

  // Leads who clicked a follow-up email in the last two days and aren't booked yet: call them now.
  const hotLeads = prismaClient.callIntelLead.findMany({
    where: { userId, hotAt: { gte: new Date(now - 48 * 60 * 60 * 1000) }, approachAt: null, approachedAt: null, outcome: null },
    orderBy: { hotAt: 'desc' },
    select: { id: true, name: true, hotAt: true },
    take: 5,
  })

  const [user, pending, grants, draftCount, reviewsWaiting, openQuestions, soon, orders, forms, connection, memoriesWaiting, schedules, whatsApp] = await Promise.all([
    prismaClient.user.findUnique({ where: { id: userId }, select: { subscription: true } }),
    loadPendingRequests(userId),
    loadToolGrants(userId),
    prismaClient.messageDraft.count({ where: { userId } }),
    prismaClient.review.findMany({
      where: { userId, status: 'SUBMITTED' },
      orderBy: { submittedAt: 'desc' },
      select: { id: true, customerName: true, rating: true, submittedAt: true },
      take: 50,
    }),
    prismaClient.questionGroup.findMany({
      where: { userId, status: 'OPEN', askedCount: { gt: 0 } },
      orderBy: { askedCount: 'desc' },
      select: { webinarId: true, label: true, updatedAt: true },
      take: 50,
    }),
    prismaClient.webinar.findMany({
      where: {
        presenterId: userId,
        deletedAt: null,
        kind: { not: 'PRODUCT' },
        webinarStatus: { in: ['SCHEDULED', 'WAITING_ROOM', 'LIVE'] },
        startTime: { gte: new Date(now - 6 * 60 * 60 * 1000), lte: new Date(now + SOON_HOURS * 60 * 60 * 1000) },
      },
      orderBy: { startTime: 'asc' },
      select: { id: true, title: true, slug: true, startTime: true, webinarStatus: true },
      take: 5,
    }),
    prismaClient.order.findMany({
      where: { userId, createdAt: { gte: since }, status: { in: ['PENDING', 'DEPOSIT_PAID', 'PAID'] } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        amountTotalCents: true,
        amountPaidCents: true,
        currency: true,
        createdAt: true,
        paidAt: true,
        webinar: { select: { id: true, title: true } },
        contact: { select: { name: true, email: true, phone: true } },
      },
      take: 20,
    }),
    business
      ? prismaClient.formSubmission.findMany({
          where: { workspaceId: business.workspaceId, createdAt: { gte: since } },
          orderBy: { createdAt: 'desc' },
          select: { id: true, fields: true, createdAt: true },
          take: 10,
        })
      : [],
    business ? getWebsiteConnection(business.roomName) : null,
    prismaClient.brainMemory.findMany({
      where: { userId, status: 'SUGGESTED' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, title: true, createdAt: true },
      take: 50,
    }),
    // Scheduled /ai jobs: listed with their controls, and their runs of the last day below.
    listSchedules(userId),
    prismaClient.whatsAppConnection.findUnique({ where: { userId }, select: { aiReplies: true, aiPausedUntil: true } }),
  ])
  const scheduleRuns = schedules.filter((row) => row.lastRunAt && new Date(row.lastRunAt).getTime() >= now - 24 * 60 * 60 * 1000)

  const items: CreatorNotification[] = []

  // Needs you: things that stay until the creator does them.
  for (const chat of await heldWhatsApp) {
    const messages = Array.isArray(chat.messages) ? (chat.messages as Record<string, unknown>[]) : []
    const last = messages.at(-1)
    // The creator wrote last: they are on it.
    if (!last || last.from === 'creator') continue
    const handoff = [...messages].reverse().find((message) => typeof message.handoff === 'string')
    const number = chat.externalId.slice('whatsapp:'.length)
    items.push({
      id: `whatsapp-handoff:${chat.id}:${text(last.timestamp)}`,
      section: 'needs',
      icon: 'question',
      title: `WhatsApp · ${/^\d+$/.test(number) ? `+${number}` : 'a customer'} needs you`,
      detail: handoff
        ? `The AI handed this chat to you: ${text(handoff.handoff)}. Reply from your phone or here.`
        : 'They wrote while the chat is yours. Reply from your phone or here.',
      at: text(last.timestamp) || (chat.aiPausedAt ?? new Date(now)).toISOString(),
      opensMessages: true,
      threadId: chat.id,
    })
  }
  for (const lead of await hotLeads) {
    items.push({
      id: `lead-hot:${lead.id}:${lead.hotAt?.toISOString() ?? ''}`,
      section: 'needs',
      icon: 'lead',
      title: `${lead.name} clicked your follow-up`,
      detail: 'They came to look. They are first in Ready to approach on your calendar: call them while it’s fresh.',
      at: (lead.hotAt ?? new Date(now)).toISOString(),
      opensMessages: true,
      threadId: `lead:${lead.id}`,
    })
  }
  if (draftCount > 0) {
    items.push({
      id: 'drafts',
      section: 'needs',
      icon: 'draft',
      title: `${plural(draftCount, 'draft')} ready to send`,
      detail: `Your AI wrote ${draftCount === 1 ? 'it' : 'them'}. Check and send from Messages.`,
      at: new Date(now).toISOString(),
      opensMessages: true,
    })
  }
  if (reviewsWaiting.length > 0) {
    const latest = reviewsWaiting[0]!
    items.push({
      id: `reviews:${latest.id}`,
      section: 'needs',
      icon: 'review',
      title: `${plural(reviewsWaiting.length, 'new review')} to approve`,
      detail: `${latest.customerName ?? 'A customer'}${latest.rating ? ` gave ${'★'.repeat(latest.rating)}` : ' wrote one'}. Approve it to show it on your website.`,
      at: (latest.submittedAt ?? new Date(now)).toISOString(),
      href: '/ai-agents/brain?open=marketing&part=reviews',
    })
  }
  if (openQuestions.length > 0) {
    // Send the creator to the project with the most-asked open question.
    const top = openQuestions[0]!
    items.push({
      id: `questions:${openQuestions.length}`,
      section: 'needs',
      icon: 'question',
      title: `${plural(openQuestions.length, 'question')} your AI couldn’t answer`,
      detail: `Most asked: “${top.label}”. Answer once and every assistant uses it.`,
      at: top.updatedAt.toISOString(),
      href: top.webinarId ? `/projects/${top.webinarId}/questions` : '/projects/questions',
    })
  }
  if (memoriesWaiting.length > 0) {
    const latest = memoriesWaiting[0]!
    items.push({
      id: `memory:${latest.id}`,
      section: 'needs',
      icon: 'memory',
      title: `${plural(memoriesWaiting.length, 'thing')} your AI learned`,
      detail: `Latest: “${latest.title}”. Answer in Messages: keep, drop or correct it, and every assistant knows it.`,
      at: latest.createdAt.toISOString(),
      opensMessages: true,
      threadId: 'memory-review',
    })
  }
  for (const run of scheduleRuns.filter((row) => row.lastError)) {
    items.push({
      id: `schedule-failed:${run.id}:${run.lastRunAt}`,
      section: 'needs',
      icon: 'schedule',
      title: `“${run.title}” couldn’t run`,
      detail: run.lastError ?? undefined,
      at: run.lastRunAt ?? new Date(now).toISOString(),
      opensMessages: true,
      threadId: run.threadId ?? undefined,
    })
  }
  if (connection && !connection.connected) {
    items.push({
      id: 'website:none',
      section: 'needs',
      icon: 'website',
      title: 'Connect your website',
      detail: 'Chat, Voice, Form and Tour go live once your site is connected.',
      at: new Date(now).toISOString(),
      href: '/services/connection',
    })
  } else if (connection?.localOnly) {
    items.push({
      id: 'website:local',
      section: 'needs',
      icon: 'website',
      title: 'Add your live website address',
      detail: 'Only localhost is allowed, so your services won’t answer on the real site yet.',
      at: new Date(now).toISOString(),
      href: '/services/connection',
    })
  }

  // Coming up: webinars about to start, or live now.
  for (const webinar of soon) {
    const live = webinar.webinarStatus === 'LIVE'
    items.push({
      id: `soon:${webinar.id}:${webinar.webinarStatus}`,
      section: 'soon',
      icon: live ? 'live' : 'calendar',
      title: webinar.title,
      detail: live ? 'Live now. Your audience is in the room.' : webinar.webinarStatus === 'WAITING_ROOM' ? 'The waiting room is open.' : undefined,
      at: webinar.startTime.toISOString(),
      href: webinar.slug ? `/live/${webinar.slug}/room` : `/projects?edit=${webinar.id}`,
    })
  }

  // What happened lately: sales and new leads per product, form requests.
  for (const order of orders) {
    const who = order.contact?.name || order.contact?.email || order.contact?.phone || 'Someone'
    const product = order.webinar?.title ?? 'your business'
    const paid = order.status !== 'PENDING'
    items.push({
      id: `order:${order.id}:${order.status}`,
      section: 'new',
      icon: paid ? 'sale' : 'lead',
      title: paid
        ? `${order.status === 'DEPOSIT_PAID' ? 'Deposit' : 'Sale'} · ${money(order.amountPaidCents || order.amountTotalCents, order.currency)} on ${product}`
        : `New lead on ${product}`,
      detail: paid ? `${who} paid.` : `${who} started an order. Follow up while they’re interested.`,
      at: (order.paidAt ?? order.createdAt).toISOString(),
      href: order.webinar ? `/projects?edit=${order.webinar.id}` : '/projects',
    })
  }
  for (const run of scheduleRuns.filter((row) => !row.lastError)) {
    items.push({
      id: `schedule:${run.id}:${run.lastRunAt}`,
      section: 'new',
      icon: 'schedule',
      title: run.title,
      detail: 'Your scheduled job ran. Its answer is in Messages.',
      at: run.lastRunAt ?? new Date(now).toISOString(),
      opensMessages: true,
      threadId: run.threadId ?? undefined,
    })
  }
  for (const form of forms) {
    const fields = record(form.fields)
    const name = field(fields, /name/i)
    const reach = field(fields, /phone|mobile|whatsapp/i) || field(fields, /e-?mail/i)
    items.push({
      id: `form:${form.id}`,
      section: 'new',
      icon: 'form',
      title: `New form request${name ? ` from ${name}` : ''}`,
      detail: reach ? `Reach them at ${reach}.` : 'Someone filled in your website form.',
      at: form.createdAt.toISOString(),
      href: '/lead',
    })
  }

  // Approvals: a lead match shows its email; everything else is one line with Allow / Deny.
  const emailApprovals: EmailApproval[] = []
  const changeApprovals: ChangeApproval[] = []
  for (const request of pending) {
    const input = record(request.input)
    const display = record(input.display)
    const payload = record(input.payload)
    const agent = `${request.runTitle} · ${CLIENT_LABEL[request.client] ?? request.client}`
    if (EDITABLE_EMAIL_TOOLS.has(request.tool) && text(payload.body)) {
      emailApprovals.push({
        id: request.id,
        to: text(display.to),
        offer: text(payload.offer ?? display.offer),
        why: text(payload.why ?? display.whyItFits),
        subject: text(payload.subject ?? display.subject),
        body: text(payload.body),
        agent,
        at: request.createdAt.toISOString(),
      })
    } else {
      changeApprovals.push({
        id: request.id,
        title: AGENT_ACTION_LABEL[request.tool] ?? request.title,
        detail: request.detail ?? undefined,
        preview: previewOf(display),
        agent,
        at: request.createdAt.toISOString(),
      })
    }
  }

  const needsItems = items.filter((item) => item.section === 'needs').length
  return {
    items,
    emailApprovals,
    changeApprovals,
    alwaysAllowed: grants.map((grant) => ({ id: grant.id, label: AGENT_ACTION_LABEL[grant.tool] ?? grant.tool })),
    needsCount: needsItems + emailApprovals.length + changeApprovals.length,
    schedules,
    subscribed: Boolean(user?.subscription),
    whatsAppAi: whatsApp ? whatsAppAiState(whatsApp) : null,
  }
}
