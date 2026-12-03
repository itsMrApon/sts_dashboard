import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import { generateRoomChatReply } from '@/lib/services/chatReply'
import { canSendEmail, isDeliverableEmail, sendPlainEmail } from '@/lib/email/sendEmail'
import { emailReplyAddress } from '@/lib/email/inboundEmail'
import { claimDelivery, decryptedApiKey } from '@/lib/whatsapp/connection'
import { fillTemplate, sendTemplate } from '@/lib/whatsapp/kapso'
import { whatsAppTemplatesFor } from '@/lib/whatsapp/templates'
import {
  appendToProjectChat,
  CHANNEL_STYLE,
  firstName,
  parseTemplateRef,
  projectChatFor,
  projectChatIsEmpty,
  projectChatSetup,
  templateValues,
  type ProjectChat,
} from './attendeeChat'
import type { PublicOfferRecord } from './publicOffer'

/**
 * The first message after someone signs up for a project: an email written by the project's AI,
 * or the creator's approved WhatsApp greeting template. Sent once per person per project, and only
 * when their project chat is still empty. Both land in that chat, so their answers continue it.
 */
export async function greetNewAttendee(
  offer: PublicOfferRecord,
  contact: { id: string; name: string | null; email: string | null; phone: string | null },
  method: 'email' | 'whatsapp',
) {
  const chat = projectChatFor(offer, contact.id)
  if (!chat) return
  if (!(await projectChatIsEmpty(chat))) return
  if (!(await claimDelivery(`greeting:${offer.id}:${contact.id}`, 'greeting'))) return
  try {
    if (method === 'email' && contact.email) await greetByEmail(chat, contact.name, contact.email)
    if (method === 'whatsapp' && contact.phone) await greetOnWhatsApp(chat, contact.name, contact.phone)
  } catch (error) {
    console.warn('[greeting] not sent', method, offer.slug, error instanceof Error ? error.message : error)
  }
}

const GREETING_REQUEST = (name: string, project: string) =>
  [
    `(Not from the person: they just signed up for "${project}" with their email. Write the welcome email they get now.`,
    `Greet ${name === 'there' ? 'them' : name} by first name, thank them, say in two or three sentences what the project gives them,`,
    'and invite them to simply reply to this email with any question. Plain text, no subject line, no placeholders.)',
  ].join(' ')

async function greetByEmail(chat: ProjectChat, name: string | null, email: string) {
  const { offer } = chat
  if (!isDeliverableEmail(email) || !(await canSendEmail(offer.creatorUserId))) return
  const setup = await projectChatSetup(offer, chat.roomName, chat.contactId)
  const result = await generateRoomChatReply({
    roomName: chat.roomName,
    message: GREETING_REQUEST(firstName(name), offer.title),
    sessionId: chat.sessionId,
    extraInstruction: `${setup.instruction}\n\n${CHANNEL_STYLE.email}`,
    persona: setup.persona,
    projectId: offer.id,
    store: 'none',
  })
  const text = result.ok
    ? result.reply
    : `Hi ${firstName(name)},\n\nThanks for signing up for ${offer.title}. If you have any question, just reply to this email.`
  const subject = `Welcome to ${offer.title}`.slice(0, 200)
  const sent = await sendPlainEmail({
    userId: offer.creatorUserId,
    fromName: offer.business.name,
    to: email,
    subject,
    text,
    replyTo: await emailReplyAddress(offer.creatorUserId),
  })
  if (!sent) return
  await appendToProjectChat(chat, [{ role: 'assistant', content: text, subject, via: 'email', timestamp: new Date().toISOString() }])
}

async function greetOnWhatsApp(chat: ProjectChat, name: string | null, phone: string) {
  const { offer } = chat
  const row = await prismaClient.whatsAppConnection.findUnique({
    where: { userId: offer.creatorUserId },
    select: { greetingTemplate: true },
  })
  const ref = parseTemplateRef(row?.greetingTemplate)
  const connection = ref ? await decryptedApiKey(offer.creatorUserId) : null
  if (!ref || !connection) return
  const template = (await whatsAppTemplatesFor(offer.creatorUserId)).find((t) => t.name === ref.name && t.language === ref.language)
  if (!template) throw new Error(`The greeting template ${ref.name} (${ref.language}) is no longer approved`)
  const values = templateValues(template.params, template.named, { name: firstName(name), project: offer.title })
  await sendTemplate({ apiKey: connection.apiKey, phoneNumberId: connection.phoneNumberId, to: phone.replace(/\D/g, ''), template, values })
  const content = [template.header, fillTemplate(template.body, values), template.footer].filter(Boolean).join('\n\n')
  await appendToProjectChat(chat, [{ role: 'assistant', content, via: 'whatsapp', timestamp: new Date().toISOString() }])
}
