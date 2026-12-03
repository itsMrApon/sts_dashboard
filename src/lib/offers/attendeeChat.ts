import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import { getBusinessByRoomName } from '@/lib/business/creatorBusiness'
import { getBusinessServices } from '@/lib/services/serviceConfig'
import { chatStyleInstruction } from '@/lib/services/persona'
import { appendToConversation, readStoredMessages, type StoredMessage } from '@/lib/messages/conversationStore'
import { offerChatSessionId } from './offerAi'
import { buildOfferBrief } from './offerAiBrief'
import { contactContext } from '@/lib/leads/personBrief'
import { attendeeEmailFor } from './offerAttendance'
import { loadPublicOffer, type PublicOfferRecord } from './publicOffer'

/**
 * A project attendee talks to the project's AI over three channels: the project page, email and
 * WhatsApp. All of it lives in one conversation, `offer:<slug>:<contact>` on the project's AI room,
 * with each email or WhatsApp message tagged `via`. So the AI has one memory, Messages shows one
 * chat, and "Take over from Chat AI" (aiPausedAt) quiets the AI on every channel at once.
 */

export type AttendeeVia = 'email' | 'whatsapp'

export type ProjectChat = {
  offer: PublicOfferRecord
  roomName: string
  contactId: string
  sessionId: string
}

/** The project chat for this person on this offer, or null when the project has no AI room. */
export function projectChatFor(offer: PublicOfferRecord, contactId: string): ProjectChat | null {
  if (!offer.agentRoomName) return null
  return { offer, roomName: offer.agentRoomName, contactId, sessionId: offerChatSessionId(offer.slug, contactId) }
}

/**
 * The project this person signed up for most recently (the latest project's AI answers when they
 * are on several). Matched through the attendance list, which every sign-up writes.
 */
export async function latestProjectChat(
  userId: string,
  contact: { id: string; email: string | null; phone: string | null },
): Promise<ProjectChat | null> {
  const attendance = await prismaClient.attendance.findFirst({
    where: {
      user: { email: attendeeEmailFor(contact) },
      webinar: { presenterId: userId, deletedAt: null, slug: { not: null } },
    },
    orderBy: { createdAt: 'desc' },
    select: { webinar: { select: { slug: true } } },
  })
  const slug = attendance?.webinar.slug
  if (!slug) return null
  const offer = await loadPublicOffer(slug)
  return offer ? projectChatFor(offer, contact.id) : null
}

/** The creator's contact behind a WhatsApp number (stored as +digits). */
export async function contactByPhone(userId: string, phone: string) {
  const digits = phone.replace(/\D/g, '')
  if (digits.length < 8) return null
  return prismaClient.contact.findFirst({
    where: { userId, phone: { in: [`+${digits}`, digits] } },
    select: { id: true, name: true, email: true, phone: true },
  })
}

export async function contactByEmail(userId: string, email: string) {
  return prismaClient.contact.findFirst({
    where: { userId, email: { equals: email.trim(), mode: 'insensitive' } },
    select: { id: true, name: true, email: true, phone: true },
  })
}

/**
 * The system prompt additions the project chat uses on every channel: the Chat AI style, the
 * offer brief and, when the business knows this person, what it knows about them.
 */
export async function projectChatSetup(offer: PublicOfferRecord, roomName: string, contactId?: string) {
  const [business, person] = await Promise.all([getBusinessByRoomName(roomName), contactId ? contactContext(offer.creatorUserId, contactId) : null])
  const chat = business ? (await getBusinessServices(business.workspaceId)).chat : null
  const brief = buildOfferBrief(
    { title: offer.title, description: offer.description, businessName: offer.business.name, prices: offer.prices },
    'chat',
  )
  const instruction = [chat ? chatStyleInstruction(chat.config) : null, brief, person].filter(Boolean).join('\n\n')
  return { instruction, persona: chat?.agent ?? null }
}

export const CHANNEL_STYLE: Record<AttendeeVia, string> = {
  whatsapp: 'You are replying on WhatsApp. Write plain text (no markdown, no headings), short paragraphs, and paste links as plain URLs.',
  email:
    'You are replying by email. Write plain text (no markdown), a short greeting line, a few short paragraphs, and paste links as plain URLs. Do not write a subject line and do not sign with a placeholder name.',
}

export async function projectConversation(chat: ProjectChat) {
  return prismaClient.messageConversation.findFirst({
    where: { externalId: chat.sessionId, channel: { roomName: chat.roomName } },
    select: { id: true, messages: true, aiPausedAt: true },
  })
}

/** Adds messages to the person's project chat (creating it), leaving take-over as it is. */
export async function appendToProjectChat(chat: ProjectChat, messages: StoredMessage[]) {
  return appendToConversation({
    roomName: chat.roomName,
    userId: chat.offer.creatorUserId,
    externalId: chat.sessionId,
    messages,
  })
}

export async function projectChatIsEmpty(chat: ProjectChat) {
  const conversation = await projectConversation(chat)
  return readStoredMessages(conversation?.messages).length === 0
}

/**
 * Values for an approved template's blanks from what we know. Named blanks are matched by their
 * name ("name", "project", "time", "link"…); numbered ones are filled in that order.
 */
export function templateValues(
  params: string[],
  named: boolean,
  known: { name: string; project: string; when?: string; link?: string },
): Record<string, string> {
  const ordered = [known.name, known.project, known.when ?? '', known.link ?? '']
  const values: Record<string, string> = {}
  params.forEach((key, index) => {
    if (!named) {
      values[key] = ordered[Number(key) - 1] ?? ordered[index] ?? ''
      return
    }
    if (/name|customer|client|first/i.test(key)) values[key] = known.name
    else if (/project|offer|product|event|webinar|course|title|program/i.test(key)) values[key] = known.project
    else if (/time|date|when|start/i.test(key)) values[key] = known.when ?? ''
    else if (/link|url|join/i.test(key)) values[key] = known.link ?? ''
    else values[key] = ordered[index] ?? ''
  })
  return values
}

/** "name|language" as saved in Integrations → WhatsApp. */
export function parseTemplateRef(value: string | null | undefined): { name: string; language: string } | null {
  const [name, language] = (value ?? '').split('|')
  return name && language ? { name, language } : null
}

export function firstName(name: string | null | undefined) {
  return name?.trim().split(/\s+/)[0] || 'there'
}

/** Where a project chat lives, from its conversation id (for the email reply job). */
export async function projectChatFromConversation(conversationId: string): Promise<ProjectChat | null> {
  const conversation = await prismaClient.messageConversation.findUnique({
    where: { id: conversationId },
    select: { externalId: true, channel: { select: { roomName: true } } },
  })
  const match = conversation?.externalId.match(/^offer:([a-z0-9-]{1,80}):([0-9a-f-]{36})$/)
  if (!conversation || !match) return null
  const offer = await loadPublicOffer(match[1]!)
  if (!offer) return null
  // A project can move to another AI room; the conversation stays where it was written.
  return { offer, roomName: conversation.channel.roomName, contactId: match[2]!, sessionId: conversation.externalId }
}
