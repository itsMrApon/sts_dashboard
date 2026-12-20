import { prismaClient } from '@/lib/prismaClient'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { generateRoomChatReply } from '@/lib/services/chatReply'
import { channelAssistant } from '@/lib/agents/ownAssistants'
import { claimDelivery, type ResolvedConnection } from '@/lib/whatsapp/connection'
import { sendText } from '@/lib/whatsapp/kapso'
import { appendToConversation, readStoredMessages, type StoredMessage } from '@/lib/messages/conversationStore'
import { sendOfferChatAlert } from '@/lib/telegram/telegramAlerts'
import { leadPersonContext } from '@/lib/leads/personBrief'
import { sanitizeWhatsAppBehaviour } from '@/lib/whatsapp/behaviour'
import { readReplyActions, replyInstruction } from '@/lib/whatsapp/replyPlan'
import { ensureWhatsAppLead, missingDetails, saveCollectedDetails, type WhatsAppLead } from '@/lib/whatsapp/whatsappLeads'
import { sendHandOffAlert } from '@/lib/whatsapp/handOffAlert'
import { WHATSAPP_RULES, withWhatsAppRules } from '@/lib/whatsapp/assistantRules'
import {
  appendToProjectChat,
  CHANNEL_STYLE,
  contactByPhone,
  latestProjectChat,
  projectChatSetup,
  projectConversation,
  type ProjectChat,
} from '@/lib/offers/attendeeChat'

/** One message as Kapso sends it (payload v2). Fields may be missing; read defensively. */
type KapsoMessageEvent = {
  message?: {
    id?: string
    type?: string
    from?: string
    from_user_id?: string
    /** Who an outgoing message went to. */
    to?: string
    text?: { body?: string }
    /** origin: business_app (the WhatsApp Business app on the creator's phone), cloud_api (sent by sts-ai)… */
    kapso?: { direction?: string; content?: string; origin?: string }
  }
  conversation?: { id?: string; phone_number?: string; contact_name?: string }
  phone_number_id?: string
}

/**
 * A chat the creator took over (a reply from their phone or from Messages, or Take over) goes back
 * to the AI after this long without anything from them: when the customer writes again, it answers.
 */
const HAND_BACK_MS = 30 * 60 * 1000

/** Someone whose last message was longer ago than this is welcomed back, not answered cold. */
const RETURNING_AFTER_MS = 12 * 60 * 60 * 1000

/** Single event or a buffered batch ({ batch: true, data: [...] }). */
export function eventsFromBody(body: unknown): KapsoMessageEvent[] {
  if (!body || typeof body !== 'object') return []
  const record = body as { batch?: unknown; data?: unknown }
  if (record.batch === true && Array.isArray(record.data)) return record.data as KapsoMessageEvent[]
  return [body as KapsoMessageEvent]
}

/** A message the number sent (Kapso's message.sent, or an outbound copy of one). */
export function isOutgoing(event: KapsoMessageEvent, eventName: string | null): boolean {
  return eventName === 'whatsapp.message.sent' || event.message?.kapso?.direction === 'outbound'
}

/** True while the creator still holds the chat; false once it was never taken or has gone back. */
function stillTakenOver(pausedAt: Date | null | undefined, now = Date.now()): boolean {
  return Boolean(pausedAt && now - pausedAt.getTime() < HAND_BACK_MS)
}

/** True when the creator took the chat over after `since` (while the AI was writing). */
function takenOverSince(pausedAt: Date | null | undefined, since: Date): boolean {
  return Boolean(pausedAt && pausedAt.getTime() >= since.getTime())
}

function messageText(message: NonNullable<KapsoMessageEvent['message']>): string {
  return ((message.type === 'text' ? message.text?.body : message.kapso?.content) ?? '').trim()
}

async function businessConversation(roomName: string, sessionId: string) {
  return prismaClient.messageConversation.findFirst({
    where: { externalId: sessionId, channel: { roomName } },
    select: { id: true, aiPausedAt: true, messages: true },
  })
}

/** The WhatsApp assistant's Behaviour (AI Agents → WhatsApp), with defaults for what is unset. */
async function behaviourOf(assistantId: string | null | undefined) {
  const row = assistantId
    ? await prismaClient.liveKitAgent.findUnique({ where: { id: assistantId }, select: { serviceSettings: true } })
    : null
  const settings = row?.serviceSettings && typeof row.serviceSettings === 'object' ? (row.serviceSettings as Record<string, unknown>) : {}
  return sanitizeWhatsAppBehaviour(settings.whatsapp)
}

function firstNameOf(lead: WhatsAppLead | null, profileName: string | null | undefined): string | null {
  const name = [lead?.name, profileName].find((value) => value && /\p{L}/u.test(value) && !/^\+?\d/.test(value))
  return name?.trim().split(/\s+/)[0] ?? null
}

async function handBack(conversationId: string) {
  await prismaClient.messageConversation.update({ where: { id: conversationId }, data: { aiPausedAt: null } })
}

/**
 * The creator answered from the WhatsApp Business app on their phone: the message joins the chat
 * (so Messages shows it) and that chat is theirs, so the AI stays quiet in it. Messages sts-ai
 * sent itself (origin cloud_api: the AI, or a reply from Messages) are already stored and skipped.
 */
export async function handleOutgoingMessage(connection: ResolvedConnection, event: KapsoMessageEvent) {
  const message = event.message
  if (!message?.id) return
  if (event.phone_number_id && event.phone_number_id !== connection.phoneNumberId) return
  const origin = message.kapso?.origin
  if (origin !== 'business_app') {
    // Anything other than our own sends is worth seeing while phone replies are new.
    if (origin && origin !== 'cloud_api') console.info('[whatsapp] outgoing message not handled, origin:', origin)
    return
  }
  if (!(await claimDelivery(`whatsapp-out:${message.id}`, 'whatsapp'))) return

  const phone = message.to || event.conversation?.phone_number || null
  if (!phone) return
  const reply: StoredMessage = {
    role: 'assistant',
    from: 'creator',
    content: messageText(message) || '(sent from the WhatsApp app)',
    timestamp: new Date().toISOString(),
  }

  const contact = await contactByPhone(connection.userId, phone)
  const project = contact ? await latestProjectChat(connection.userId, contact) : null
  if (project) {
    await appendToProjectChat(project, [{ ...reply, via: 'whatsapp' }], { pause: true })
  } else {
    const business = await getCreatorBusiness(connection.userId)
    if (!business) return
    await appendToConversation({
      roomName: business.roomName,
      userId: connection.userId,
      externalId: `whatsapp:${phone}`.slice(0, 128),
      messages: [reply],
      pause: true,
    })
  }
  console.info('[whatsapp] creator replied from the phone app: the AI is quiet in that chat')
}

/**
 * Answers one inbound WhatsApp text with the creator's WhatsApp assistant and sends the reply
 * back through their Kapso number. Quiet while the creator holds the chat (until 30 minutes after
 * their last word), while the AI is paused (the STS button), or for a retry already handled.
 */
export async function handleInboundMessage(connection: ResolvedConnection, event: KapsoMessageEvent, deliveryKey: string | null) {
  const message = event.message
  if (!message?.id || message.kapso?.direction === 'outbound') return
  if (event.phone_number_id && event.phone_number_id !== connection.phoneNumberId) return

  // Dedupe on the message id, which stays the same across Kapso's retries of one message.
  if (!(await claimDelivery(`whatsapp:${message.id}`, 'whatsapp'))) {
    if (deliveryKey) console.info('[whatsapp] retry already handled', deliveryKey)
    return
  }

  await prismaClient.whatsAppConnection.update({ where: { id: connection.id }, data: { lastInboundAt: new Date() } })

  const text = messageText(message)
  if (!text) return
  const phone = message.from || event.conversation?.phone_number || null
  const senderKey = phone || message.from_user_id
  if (!senderKey) return

  // Someone who signed up for a project: their latest project's AI answers, in their project chat.
  const contact = phone ? await contactByPhone(connection.userId, phone) : null
  const project = contact ? await latestProjectChat(connection.userId, contact) : null
  if (project) {
    await answerProjectMessage(connection, project, { text, phone, messageId: message.id, fromUserId: message.from_user_id ?? null })
    return
  }

  const business = await getCreatorBusiness(connection.userId)
  if (!business) return
  const sessionId = `whatsapp:${senderKey}`.slice(0, 128)
  const incoming: StoredMessage = { role: 'user', content: text, timestamp: new Date().toISOString() }
  const store = (messages: StoredMessage[], pause?: boolean) =>
    appendToConversation({ roomName: business.roomName, userId: connection.userId, externalId: sessionId, messages, pause })

  // Every number is a lead (Lead → List), made on its first message. A failure here must not
  // cost the customer their answer.
  const profileName = event.conversation?.contact_name ?? null
  let lead = phone ? await ensureWhatsAppLead(connection.userId, phone, profileName).catch(() => null) : null

  const conversation = await businessConversation(business.roomName, sessionId)
  if (stillTakenOver(conversation?.aiPausedAt) || !connection.aiAnswering) {
    // No AI reply, but keep the message so it shows in Messages for the creator to answer.
    await store([incoming])
    return
  }
  if (conversation?.aiPausedAt) await handBack(conversation.id)

  // The WhatsApp assistant answers (made the first time it is needed), never the website chat's,
  // with its built-in rules first and the creator's prompt after, then this chat's moment: how to
  // open, sales, what to collect, when to hand over, and what the business knows about them.
  const startedAt = new Date()
  const assistant = await channelAssistant(business, 'whatsapp')
  const behaviour = await behaviourOf(assistant?.id)
  const history = readStoredMessages(conversation?.messages)
  const lastAt = history.at(-1)?.timestamp ? new Date(history.at(-1)!.timestamp!) : null
  const moment = replyInstruction({
    behaviour,
    businessName: business.name,
    firstName: firstNameOf(lead, profileName),
    firstContact: history.length === 0,
    returningSince: lastAt && startedAt.getTime() - lastAt.getTime() > RETURNING_AFTER_MS ? lastAt : null,
    missing: missingDetails(lead),
  })
  const known = lead ? await leadPersonContext(connection.userId, lead.id).catch(() => null) : null
  const result = await generateRoomChatReply({
    roomName: business.roomName,
    message: text,
    sessionId,
    persona: assistant ? withWhatsAppRules(assistant) : null,
    // No WhatsApp assistant (it could not be made): the rules still apply.
    extraInstruction: [assistant ? null : WHATSAPP_RULES, moment, known].filter(Boolean).join('\n\n'),
    // Stored below, once it is known whether the reply went out.
    store: 'none',
  })
  if (!result.ok) {
    console.warn('[whatsapp] no reply generated', result.status, result.error)
    await store([incoming])
    return
  }
  // The creator answered while the AI was writing: theirs goes, the AI's does not.
  if (takenOverSince((await businessConversation(business.roomName, sessionId))?.aiPausedAt, startedAt)) {
    await store([incoming])
    return
  }

  const actions = readReplyActions(result.reply)
  if (lead && actions.save) {
    lead = await saveCollectedDetails(connection.userId, lead, actions.save).catch((error) => {
      console.warn('[whatsapp] could not save lead details', error instanceof Error ? error.message : error)
      return lead
    })
  }
  const reply = actions.text || (actions.handOff ? 'Thanks! Someone from the team will reply here soon.' : '')
  if (!reply) {
    await store([incoming])
    return
  }
  await sendText({
    apiKey: connection.apiKey,
    phoneNumberId: connection.phoneNumberId,
    to: { phone, userId: message.from_user_id },
    body: reply,
    replyTo: message.id,
  })
  const answer: StoredMessage = { role: 'assistant', content: reply, timestamp: new Date().toISOString() }
  if (!actions.handOff) {
    await store([incoming, answer])
    return
  }
  // Handed over: the chat is the creator's now (the AI stays quiet until 30 minutes after their
  // last word), and they hear about it on the STS button and Telegram.
  const saved = await store([incoming, { ...answer, handoff: actions.handOff }], true)
  await sendHandOffAlert({
    userId: connection.userId,
    conversationId: saved.id,
    who: lead?.name ?? phone ?? 'A customer',
    phone,
    reason: actions.handOff,
    lastMessage: text,
  })
}

/**
 * A project attendee on WhatsApp: the message joins their project chat (with the page chat and
 * emails), and the project's AI answers unless the creator holds that chat or the AI is paused.
 */
async function answerProjectMessage(
  connection: ResolvedConnection,
  chat: ProjectChat,
  incoming: { text: string; phone: string | null; messageId: string; fromUserId: string | null },
) {
  const conversation = await projectConversation(chat)
  const alert = {
    creatorUserId: chat.offer.creatorUserId,
    webinarId: chat.offer.id,
    offerSlug: chat.offer.slug,
    offerTitle: chat.offer.title,
    contactId: chat.contactId,
    message: incoming.text,
  }
  const theirs: StoredMessage = { role: 'user', content: incoming.text, via: 'whatsapp', timestamp: new Date().toISOString() }
  const heldByCreator = stillTakenOver(conversation?.aiPausedAt)
  if (heldByCreator || !connection.aiAnswering) {
    await appendToProjectChat(chat, [theirs])
    if (heldByCreator) await sendOfferChatAlert({ ...alert, reason: 'waiting' })
    return
  }
  if (conversation?.aiPausedAt) await handBack(conversation.id)

  const startedAt = new Date()
  const setup = await projectChatSetup(chat.offer, chat.contactId)
  const result = await generateRoomChatReply({
    roomName: chat.roomName,
    message: incoming.text,
    sessionId: chat.sessionId,
    extraInstruction: `${setup.instruction}\n\n${CHANNEL_STYLE.whatsapp}`,
    persona: setup.persona,
    projectId: chat.offer.id,
    via: 'whatsapp',
    store: 'none',
  })
  if (!result.ok) {
    console.warn('[whatsapp] no project reply generated', result.status, result.error)
    await appendToProjectChat(chat, [theirs])
    return
  }
  if (takenOverSince((await projectConversation(chat))?.aiPausedAt, startedAt)) {
    await appendToProjectChat(chat, [theirs])
    return
  }
  await sendText({
    apiKey: connection.apiKey,
    phoneNumberId: connection.phoneNumberId,
    to: { phone: incoming.phone, userId: incoming.fromUserId },
    body: result.reply,
    replyTo: incoming.messageId,
  })
  await appendToProjectChat(chat, [theirs, { role: 'assistant', content: result.reply, via: 'whatsapp', timestamp: new Date().toISOString() }])
  if (!conversation) await sendOfferChatAlert({ ...alert, reason: 'new' })
}
