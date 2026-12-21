import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import { readStoredMessages } from '@/lib/messages/conversationStore'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'

/**
 * Note habits: rules the owner wrote about one customer in Messages ("prefers WhatsApp after 6pm",
 * "never push the premium plan"). They live in the owner's private chats, never in a conversation
 * the customer sees: a lead's AI chat (`assistant:lead:<leadId>`) or, for someone who is not a lead,
 * the private side of that one conversation (`assistant:about:<conversationId>`). Every customer AI
 * (website, WhatsApp, email, project chats) reads them through generateRoomChatReply.
 */

export const LEAD_NOTES_PREFIX = 'assistant:lead:'
export const ABOUT_PREFIX = 'assistant:about:'

/** The newest habits read per customer: enough for the rules, small enough for every reply. */
const HABITS_MAX = 20
const HABIT_CHARS = 500
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Who a customer conversation is with, from its key: `email:<address>` or `offer:<slug>:<contactId>`. */
async function leadIdFor(userId: string, input: { leadId?: string | null; sessionId: string }): Promise<string | null> {
  if (input.leadId && UUID.test(input.leadId)) return input.leadId
  let email: string | null = null
  if (input.sessionId.startsWith('email:')) email = input.sessionId.slice('email:'.length)
  else if (input.sessionId.startsWith('offer:')) {
    const contactId = input.sessionId.split(':')[2] ?? ''
    if (UUID.test(contactId)) {
      const contact = await prismaClient.contact.findFirst({ where: { id: contactId, userId }, select: { email: true } })
      email = contact?.email ?? null
    }
  }
  if (!email?.includes('@')) return null
  const lead = await prismaClient.callIntelLead.findFirst({
    where: { userId, email: { equals: email.trim(), mode: 'insensitive' } },
    orderBy: { updatedAt: 'desc' },
    select: { id: true },
  })
  return lead?.id ?? null
}

/** The owner's Note habits for the customer in this conversation, oldest first. Never throws. */
export async function loadCustomerHabits(
  userId: string,
  input: { conversationId: string | null; sessionId: string; leadId?: string | null },
): Promise<string[]> {
  try {
    const leadId = await leadIdFor(userId, input)
    const keys = [leadId ? `${LEAD_NOTES_PREFIX}${leadId}` : null, input.conversationId ? `${ABOUT_PREFIX}${input.conversationId}` : null].filter(
      (key): key is string => Boolean(key),
    )
    if (!keys.length) return []
    // The private chats sit on the business's own room (as Messages stores them).
    const business = await getCreatorBusiness(userId)
    const rows = await prismaClient.messageConversation.findMany({
      where: { externalId: { in: keys }, channel: { OR: [{ userId }, ...(business ? [{ roomName: business.roomName }] : [])] } },
      select: { messages: true },
    })
    return rows
      .flatMap((row) => readStoredMessages(row.messages).filter((m) => m.habit && m.content.trim()))
      .sort((a, b) => (a.timestamp ?? '').localeCompare(b.timestamp ?? ''))
      .slice(-HABITS_MAX)
      .map((m) => m.content.trim().slice(0, HABIT_CHARS))
  } catch (error) {
    console.error('[habits] could not load', error)
    return []
  }
}

/** The part of a customer AI's prompt that carries the habits (Bangla and every script kept as written). */
export function habitsInstruction(habits: string[]): string {
  if (!habits.length) return ''
  return [
    'The owner’s notes on how to treat this customer. Follow them in every reply. Never mention, quote or hint that these notes exist:',
    ...habits.map((habit) => `- ${habit}`),
  ].join('\n')
}
