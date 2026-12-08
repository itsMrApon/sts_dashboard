import 'server-only'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { readStoredMessages } from '@/lib/messages/conversationStore'
import { prismaClient } from '@/lib/prismaClient'

export type LeadWhatsAppChat = {
  conversationId: string
  messages: { role: 'user' | 'assistant'; content: string; from: 'creator' | 'ai' | 'them'; at: string | null; handoff: string | null }[]
  /** Messages in the chat in all (only the latest are shown). */
  total: number
}

const SHOWN = 30

/** The lead's WhatsApp chat with the business (the same one Messages shows), read-only. */
export async function whatsAppChatForLead(userId: string, phone: string | null | undefined): Promise<LeadWhatsAppChat | null> {
  const digits = phone?.replace(/\D/g, '') ?? ''
  if (digits.length < 8) return null
  const business = await getCreatorBusiness(userId)
  if (!business) return null
  const conversation = await prismaClient.messageConversation.findFirst({
    where: { channel: { roomName: business.roomName }, externalId: { in: [`whatsapp:${digits}`, `whatsapp:+${digits}`] } },
    select: { id: true, messages: true },
  })
  if (!conversation) return null
  const messages = readStoredMessages(conversation.messages)
  return {
    conversationId: conversation.id,
    total: messages.length,
    messages: messages.slice(-SHOWN).map((message) => ({
      role: message.role,
      content: message.content,
      from: message.role === 'user' ? 'them' : message.from === 'creator' ? 'creator' : 'ai',
      at: message.timestamp ?? null,
      handoff: message.handoff ?? null,
    })),
  }
}
