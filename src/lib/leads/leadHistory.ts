import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import { readStoredMessages, type StoredMessage } from '@/lib/messages/conversationStore'
import { loadPersonMemories } from '@/lib/brain/memory/memoryStore'
import { attendeeEmailFor } from '@/lib/offers/offerAttendance'
import { isSyntheticBusinessEmail } from '@/lib/leads/serperMaps'
import { contactIdsForLead, phoneDigits } from '@/lib/leads/leadIdentity'
import type { LeadHistory, LeadHistoryChat } from './leadHistoryTypes'

/**
 * Everything the business has with one lead, read live from where it lives: their chats (email,
 * WhatsApp, project pages), the projects they registered for or bought, and the notes Brain →
 * Memory kept about them. Tied by lead id where it can be, then by their email and number.
 */

const MAX_CHATS = 12
const MAX_PROJECTS = 12
const MAX_MEMORIES = 12
const PREVIEW_CHARS = 140

const STAGE_LABEL: Record<string, string> = {
  REGISTERED: 'Registered',
  ATTENDED: 'Attended',
  ADDED_TO_CART: 'Started checkout',
  FOLLOW_UP: 'Follow-up',
  BREAKOUT_ROOM: 'Breakout room',
  CONVERTED: 'Bought',
}

const iso = (date: Date | null | undefined) => (date ? date.toISOString() : null)

function chatKind(externalId: string): LeadHistoryChat['kind'] {
  if (externalId.startsWith('email:')) return 'email'
  if (externalId.startsWith('whatsapp:')) return 'whatsapp'
  return 'project'
}

type LeadKeys = { id: string; email: string; phone: string | null }

/** A chat with the lead in Messages, messages read. Never empty. */
export type LeadConversation = {
  id: string
  kind: LeadHistoryChat['kind']
  /** "Email", "WhatsApp" or the project's title. */
  label: string
  messages: StoredMessage[]
  updatedAt: Date
}

/** The lead's buyer records on project pages (by lead id, then email and number). */
async function leadContactKeys(userId: string, lead: LeadKeys) {
  const contactIds = await contactIdsForLead(userId, lead)
  const contacts = contactIds.length
    ? await prismaClient.contact.findMany({ where: { id: { in: contactIds } }, select: { id: true, email: true, phone: true } })
    : []
  return { contactIds, contacts }
}

/**
 * The lead's chats in Messages, newest first: their email thread, their WhatsApp chat (the whole
 * number checked, not only its last digits) and their chats on project pages.
 */
export async function findLeadConversations(
  userId: string,
  lead: LeadKeys,
  limit = MAX_CHATS,
  knownContactIds?: string[],
): Promise<LeadConversation[]> {
  const contactIds = knownContactIds ?? (await leadContactKeys(userId, lead)).contactIds
  const digits = phoneDigits(lead.phone)
  const realEmail = isSyntheticBusinessEmail(lead.email) || /@lead\.invalid$/i.test(lead.email) ? null : lead.email.toLowerCase()
  const matches = [
    ...(realEmail ? [{ externalId: { equals: `email:${realEmail}`, mode: 'insensitive' as const } }] : []),
    ...(digits ? [{ AND: [{ externalId: { startsWith: 'whatsapp:' } }, { externalId: { endsWith: digits.slice(-9) } }] }] : []),
    ...contactIds.map((contactId) => ({ AND: [{ externalId: { startsWith: 'offer:' } }, { externalId: { endsWith: `:${contactId}` } }] })),
  ]
  if (!matches.length) return []
  const rows = await prismaClient.messageConversation.findMany({
    where: { channel: { userId }, OR: matches },
    orderBy: { updatedAt: 'desc' },
    take: limit,
    select: { id: true, externalId: true, messages: true, updatedAt: true },
  })

  // Project titles for project chats (offer:<slug>:<contact>).
  const slugs = [...new Set(rows.flatMap((row) => (row.externalId.startsWith('offer:') ? [row.externalId.split(':')[1] ?? ''] : [])))]
  const titleBySlug = new Map(
    slugs.length
      ? (await prismaClient.webinar.findMany({ where: { presenterId: userId, slug: { in: slugs } }, select: { slug: true, title: true } })).map(
          (row) => [row.slug ?? '', row.title],
        )
      : [],
  )

  return rows.flatMap((row) => {
    // A WhatsApp number that only shares the last digits is someone else.
    if (row.externalId.startsWith('whatsapp:')) {
      const theirs = phoneDigits(row.externalId.slice('whatsapp:'.length))
      if (!theirs || !digits || !(theirs.endsWith(digits) || digits.endsWith(theirs))) return []
    }
    const messages = readStoredMessages(row.messages)
    if (!messages.length) return []
    const kind = chatKind(row.externalId)
    const label =
      kind === 'project' ? (titleBySlug.get(row.externalId.split(':')[1] ?? '') ?? 'Project page') : kind === 'email' ? 'Email' : 'WhatsApp'
    return [{ id: row.id, kind, label, messages, updatedAt: row.updatedAt }]
  })
}

export async function loadLeadHistory(userId: string, leadId: string): Promise<LeadHistory | null> {
  const lead = await prismaClient.callIntelLead.findFirst({
    where: { id: leadId, userId },
    select: { id: true, email: true, phone: true },
  })
  if (!lead) return null

  const { contactIds, contacts } = await leadContactKeys(userId, lead)
  // Attendances hang off the global attendee address (their email, or the WhatsApp-only one).
  const attendeeEmails = [...new Set([lead.email.toLowerCase(), ...contacts.map((contact) => attendeeEmailFor(contact).toLowerCase())])]

  const [conversations, attendances, orders, memories, suggested] = await Promise.all([
    findLeadConversations(userId, lead, MAX_CHATS, contactIds),
    prismaClient.attendance.findMany({
      where: { webinar: { presenterId: userId, deletedAt: null }, user: { email: { in: attendeeEmails } } },
      orderBy: { createdAt: 'desc' },
      take: MAX_PROJECTS,
      select: { webinarId: true, attendedType: true, createdAt: true, webinar: { select: { title: true, slug: true } } },
    }),
    contactIds.length
      ? prismaClient.order.findMany({
          where: { userId, contactId: { in: contactIds } },
          orderBy: { createdAt: 'desc' },
          take: MAX_PROJECTS,
          select: {
            webinarId: true,
            status: true,
            amountTotalCents: true,
            amountPaidCents: true,
            currency: true,
            createdAt: true,
            webinar: { select: { title: true, slug: true } },
          },
        })
      : [],
    loadPersonMemories(userId, { leadId: lead.id, email: lead.email }, MAX_MEMORIES),
    prismaClient.brainMemory.count({
      where: { userId, status: 'SUGGESTED', OR: [{ personLeadId: lead.id }, { personEmail: lead.email.toLowerCase() }] },
    }),
  ])

  const chats: LeadHistoryChat[] = conversations.map((row) => {
    const last = row.messages[row.messages.length - 1]
    return {
      conversationId: row.id,
      kind: row.kind,
      label: row.label,
      preview: last.content.replace(/\s+/g, ' ').trim().slice(0, PREVIEW_CHARS),
      lastFrom: last.role === 'user' ? 'them' : last.from === 'creator' ? 'you' : 'ai',
      count: row.messages.length,
      at: last.timestamp ?? iso(row.updatedAt),
    }
  })

  // One row per project: registered and the furthest order.
  const projects = new Map<string, LeadHistory['projects'][number]>()
  for (const row of attendances) {
    projects.set(row.webinarId, {
      webinarId: row.webinarId,
      title: row.webinar.title,
      slug: row.webinar.slug,
      joined: iso(row.createdAt),
      stage: STAGE_LABEL[row.attendedType] ?? null,
      order: null,
    })
  }
  for (const row of orders) {
    if (!row.webinarId || !row.webinar) continue
    const entry = projects.get(row.webinarId) ?? {
      webinarId: row.webinarId,
      title: row.webinar.title,
      slug: row.webinar.slug,
      joined: iso(row.createdAt),
      stage: null,
      order: null,
    }
    // Orders come newest first: keep a paid one over a newer abandoned checkout.
    const rank = (status: string) => (status === 'PAID' ? 3 : status === 'DEPOSIT_PAID' ? 2 : status === 'PENDING' ? 1 : 0)
    if (!entry.order || rank(row.status) > rank(entry.order.status)) {
      entry.order = { status: row.status, paidCents: row.amountPaidCents, totalCents: row.amountTotalCents, currency: row.currency }
    }
    projects.set(row.webinarId, entry)
  }

  return {
    chats,
    projects: [...projects.values()],
    memories: memories.map((memory) => ({ id: memory.id, title: memory.title, text: memory.text, source: memory.sourceLabel })),
    suggestedMemories: suggested,
  }
}
