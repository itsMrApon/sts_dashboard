import 'server-only'
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { prismaClient } from '@/lib/prismaClient'
import { enterRegionOf } from '@/lib/db/regionLookup'
import { decryptToken, encryptToken } from '@/lib/messages/encrypt'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { appendToConversation, readStoredMessages } from '@/lib/messages/conversationStore'
import { generateRoomChatReply } from '@/lib/services/chatReply'
import { channelAssistant } from '@/lib/agents/ownAssistants'
import { saveDraft } from '@/lib/messages/drafts'
import type { CreatorBusiness } from '@/lib/business/creatorBusiness'
import { sendOfferChatAlert } from '@/lib/telegram/telegramAlerts'
import { sendPlainEmail } from './sendEmail'
import {
  appendToProjectChat,
  CHANNEL_STYLE,
  contactByEmail,
  latestProjectChat,
  projectChatFromConversation,
  projectChatSetup,
  projectConversation,
} from '@/lib/offers/attendeeChat'

/**
 * Email replies to a creator, received by Resend on the creator's own domain (Receiving + an MX
 * record) and posted to /api/email/inbound/<token>. A project attendee's email goes into their
 * project chat and the project's AI answers about two minutes later (so a quick second email is
 * answered together); anyone else's lands in Messages for the creator.
 */

const RESEND_API = 'https://api.resend.com'
const RESEND_HOST = 'smtp.resend.com'
const TIMEOUT_MS = 15_000
export const EMAIL_REPLY_DELAY_MS = 2 * 60 * 1000
const MAX_TEXT = 8000

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export function inboundEmailUrl(baseUrl: string, token: string) {
  return `${baseUrl.replace(/\/+$/, '')}/api/email/inbound/${token}`
}

export type EmailReceivingView = {
  /** The creator sends with Resend (receiving needs it). */
  resend: boolean
  on: boolean
  token: string | null
  replyAddress: string | null
  fromEmail: string | null
  lastInboundAt: string | null
}

export async function loadEmailReceivingView(userId: string): Promise<EmailReceivingView> {
  const row = await prismaClient.emailConnection.findUnique({ where: { userId } })
  return {
    resend: row?.host === RESEND_HOST,
    on: Boolean(row?.inboundSecretEnc && row.inboundTokenHash),
    token: decryptToken(row?.inboundTokenEnc) ?? null,
    replyAddress: row?.replyAddress ?? null,
    fromEmail: row?.fromEmail ?? null,
    lastInboundAt: row?.lastInboundAt?.toISOString() ?? null,
  }
}

/** Makes the webhook URL (kept once made) and saves the signing secret and reply address. */
export async function saveEmailReceiving(userId: string, input: { secret?: string; replyAddress: string | null }) {
  const row = await prismaClient.emailConnection.findUnique({ where: { userId } })
  if (!row) throw new Error('Connect your email first.')
  if (row.host !== RESEND_HOST) throw new Error('Receiving replies works with Resend. Pick Resend above first.')
  const token = decryptToken(row.inboundTokenEnc) || randomBytes(24).toString('base64url')
  await prismaClient.emailConnection.update({
    where: { userId },
    data: {
      inboundTokenEnc: encryptToken(token),
      inboundTokenHash: hashToken(token),
      replyAddress: input.replyAddress,
      ...(input.secret ? { inboundSecretEnc: encryptToken(input.secret) } : {}),
    },
  })
  return token
}

export async function turnOffEmailReceiving(userId: string) {
  await prismaClient.emailConnection.updateMany({
    where: { userId },
    data: { inboundSecretEnc: null, inboundTokenEnc: null, inboundTokenHash: null },
  })
}

/** Where people's replies should go: the reply address while receiving is on, else unchanged (the From). */
export async function emailReplyAddress(userId: string): Promise<string | null> {
  const row = await prismaClient.emailConnection.findUnique({
    where: { userId },
    select: { inboundSecretEnc: true, replyAddress: true },
  })
  return row?.inboundSecretEnc ? row.replyAddress || null : null
}

type InboundConnection = { userId: string; apiKey: string; secret: string; fromEmail: string }

export async function findInboundConnection(token: string): Promise<InboundConnection | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null
  const inboundTokenHash = hashToken(token)
  await enterRegionOf('emailTokenHash', inboundTokenHash)
  const row = await prismaClient.emailConnection.findUnique({ where: { inboundTokenHash } })
  const apiKey = decryptToken(row?.passwordEnc)
  const secret = decryptToken(row?.inboundSecretEnc)
  if (!row || !apiKey || !secret || row.host !== RESEND_HOST) return null
  return { userId: row.userId, apiKey, secret, fromEmail: row.fromEmail }
}

/**
 * Resend signs webhooks the Svix way: base64 HMAC-SHA256 of "<id>.<timestamp>.<body>" with the
 * secret after "whsec_", sent as one or more "v1,<sig>" in svix-signature. Older than 5 minutes fails.
 */
export function verifySvixSignature(rawBody: string, headers: Headers, secret: string, now = Date.now()): boolean {
  const id = headers.get('svix-id')
  const timestamp = headers.get('svix-timestamp')
  const signatures = headers.get('svix-signature')
  if (!id || !timestamp || !signatures) return false
  const seconds = Number(timestamp)
  if (!Number.isFinite(seconds) || Math.abs(now / 1000 - seconds) > 5 * 60) return false
  let key: Buffer
  try {
    key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64')
  } catch {
    return false
  }
  const expected = Buffer.from(createHmac('sha256', key).update(`${id}.${timestamp}.${rawBody}`, 'utf8').digest('base64'))
  return signatures.split(' ').some((part) => {
    const [version, signature] = part.split(',')
    if (version !== 'v1' || !signature) return false
    const given = Buffer.from(signature)
    return given.length === expected.length && timingSafeEqual(given, expected)
  })
}

type ReceivedEmail = {
  from?: string
  subject?: string | null
  text?: string | null
  html?: string | null
  message_id?: string | null
}

/** The webhook has no body; the email itself is read from Resend with the creator's key. */
async function fetchReceivedEmail(apiKey: string, emailId: string): Promise<ReceivedEmail> {
  const res = await fetch(`${RESEND_API}/emails/receiving/${encodeURIComponent(emailId)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!res.ok) {
    const reason = ((await res.json().catch(() => null)) as { message?: string } | null)?.message ?? res.statusText
    throw new Error(`Resend would not give the received email (${res.status}): ${reason}. The API key needs Full access.`)
  }
  return (await res.json()) as ReceivedEmail
}

/** "Name <a@b.com>" → a@b.com */
export function addressOf(value: string | null | undefined): string | null {
  const raw = (value ?? '').match(/<([^>]+)>/)?.[1] ?? value ?? ''
  const email = raw.trim().toLowerCase()
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) ? email : null
}

/** Only what the person wrote now: drops the quoted earlier email and the signature separator. */
export function newTextOf(email: ReceivedEmail): string {
  const source = email.text?.trim() || htmlToText(email.html ?? '')
  const lines: string[] = []
  for (const line of source.replace(/\r\n/g, '\n').split('\n')) {
    if (/^\s*>/.test(line)) break
    if (/^On .{4,200}wrote:\s*$/i.test(line.trim())) break
    if (/^-{2,}\s*Original Message\s*-{2,}/i.test(line.trim())) break
    if (/^(From|De|Von):\s/i.test(line.trim()) && lines.length) break
    if (line.trim() === '--') break
    lines.push(line)
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_TEXT)
}

function htmlToText(html: string) {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, '')
    .replace(/<blockquote[\s\S]*$/i, '')
    .replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

/**
 * The Email assistant's draft answer to an email that is not about a project, saved as the
 * conversation's draft in Messages. Leaves a draft the creator is writing alone, and a chat they
 * took over. Never throws: the email is already stored.
 */
async function draftEmailReply(business: CreatorBusiness, conversationId: string, sessionId: string, subject: string | undefined) {
  try {
    const current = await prismaClient.messageConversation.findUnique({
      where: { id: conversationId },
      select: { aiPausedAt: true, MessageDraft: { select: { source: true } } },
    })
    if (!current || current.aiPausedAt || current.MessageDraft?.source === 'you') return
    const persona = await channelAssistant(business, 'email')
    const result = await generateRoomChatReply({
      roomName: business.roomName,
      message: '',
      answerStored: true,
      sessionId,
      extraInstruction:
        'You are replying by email. Write plain text (no markdown), a short greeting line, a few short paragraphs, and paste links as plain URLs. Do not write a subject line and do not sign with a placeholder name.',
      persona,
      store: 'none',
    })
    if (!result.ok) {
      console.warn('[email-in] no draft written', result.status, result.error)
      return
    }
    const base = (subject || `Message from ${business.name}`).replace(/^(re:\s*)+/i, '')
    await saveDraft({ userId: business.userId, conversationId, kind: 'email', source: 'ai', subject: `Re: ${base}`, body: result.reply })
  } catch (error) {
    console.error('[email-in] could not draft a reply', error instanceof Error ? error.message : error)
  }
}

/**
 * Stores one received email. Returns the project conversation that now waits for the AI's answer,
 * or null (not a project attendee, the chat is taken over, or nothing new to read).
 */
export async function handleInboundEmail(connection: InboundConnection, data: { email_id?: string; from?: string; subject?: string }) {
  if (!data.email_id) return null
  const from = addressOf(data.from)
  // Never answer ourselves (a loop with our own From address).
  if (!from || from === connection.fromEmail.toLowerCase()) return null
  try {
    await prismaClient.webhookDelivery.create({ data: { key: `email-in:${data.email_id}`.slice(0, 200), source: 'email' } })
  } catch {
    return null
  }
  await prismaClient.emailConnection.update({ where: { userId: connection.userId }, data: { lastInboundAt: new Date() } })

  const email = await fetchReceivedEmail(connection.apiKey, data.email_id)
  const content = newTextOf(email)
  if (!content) return null
  const subject = (email.subject ?? data.subject ?? '').slice(0, 200) || undefined
  const messageId = email.message_id?.trim() || undefined
  const message = { role: 'user' as const, content, subject, messageId, via: 'email' as const, timestamp: new Date().toISOString() }

  const contact = await contactByEmail(connection.userId, from)
  const chat = contact ? await latestProjectChat(connection.userId, contact) : null
  if (!chat) {
    // Not a project attendee: keep it in Messages as an email chat for the creator, with a reply
    // the Email assistant drafted. Nothing is sent: the creator reads, edits and sends it.
    const business = await getCreatorBusiness(connection.userId)
    if (!business) return null
    const conversation = await appendToConversation({
      roomName: business.roomName,
      userId: connection.userId,
      externalId: `email:${from}`,
      messages: [{ role: 'user', content, subject, messageId, timestamp: message.timestamp }],
    })
    await draftEmailReply(business, conversation.id, `email:${from}`, subject)
    return null
  }

  const stored = await appendToProjectChat(chat, [message])
  const conversation = await projectConversation(chat)
  const alert = {
    creatorUserId: chat.offer.creatorUserId,
    webinarId: chat.offer.id,
    offerSlug: chat.offer.slug,
    offerTitle: chat.offer.title,
    contactId: chat.contactId,
    message: content,
  }
  if (conversation?.aiPausedAt) {
    await sendOfferChatAlert({ ...alert, reason: 'waiting' })
    return null
  }
  await prismaClient.messageConversation.update({
    where: { id: stored.id },
    data: { replyDueAt: new Date(Date.now() + EMAIL_REPLY_DELAY_MS) },
  })
  return stored.id
}

/**
 * Answers a project chat's waiting email(s) once they are due. Safe to call twice: the first
 * caller clears replyDueAt and is the only one that answers.
 */
export async function answerDueEmail(conversationId: string, now = new Date()) {
  const claimed = await prismaClient.messageConversation.updateMany({
    where: { id: conversationId, replyDueAt: { lte: now }, aiPausedAt: null },
    data: { replyDueAt: null },
  })
  if (claimed.count !== 1) return false
  const chat = await projectChatFromConversation(conversationId)
  if (!chat) return false
  const contact = await prismaClient.contact.findFirst({
    where: { id: chat.contactId, userId: chat.offer.creatorUserId },
    select: { email: true },
  })
  if (!contact?.email) return false

  const conversation = await prismaClient.messageConversation.findUnique({ where: { id: conversationId }, select: { messages: true } })
  const waiting = [...readStoredMessages(conversation?.messages)].reverse()
  const lastEmail = waiting.find((m) => m.role === 'user' && m.via === 'email')
  if (!lastEmail || waiting[0]?.role !== 'user') return false

  const setup = await projectChatSetup(chat.offer, chat.contactId)
  const result = await generateRoomChatReply({
    roomName: chat.roomName,
    message: '',
    answerStored: true,
    sessionId: chat.sessionId,
    extraInstruction: `${setup.instruction}\n\n${CHANNEL_STYLE.email}`,
    persona: setup.persona,
    projectId: chat.offer.id,
    store: 'none',
  })
  if (!result.ok) {
    console.warn('[email-in] no reply generated', result.status, result.error)
    return false
  }
  const base = (lastEmail.subject || `About ${chat.offer.title}`).replace(/^(re:\s*)+/i, '')
  const subject = `Re: ${base}`.slice(0, 200)
  const sent = await sendPlainEmail({
    userId: chat.offer.creatorUserId,
    fromName: chat.offer.business.name,
    to: contact.email,
    subject,
    text: result.reply,
    replyTo: await emailReplyAddress(chat.offer.creatorUserId),
    inReplyTo: lastEmail.messageId,
  })
  if (!sent) return false
  // The creator may have taken over while the AI wrote; the answer already went, so it is kept.
  await appendToProjectChat(chat, [{ role: 'assistant', content: result.reply, subject, via: 'email', timestamp: new Date().toISOString() }])
  return true
}

/** Backup for the timer in the webhook (a restart loses it): answers every email that is due. */
export async function sendDueEmailReplies(now = new Date()) {
  const due = await prismaClient.messageConversation.findMany({
    where: { replyDueAt: { lte: now }, aiPausedAt: null },
    select: { id: true },
    take: 25,
  })
  let answered = 0
  for (const { id } of due) {
    try {
      if (await answerDueEmail(id, now)) answered += 1
    } catch (error) {
      console.warn('[email-in] answer failed', id, error)
    }
  }
  return { emailReplies: answered }
}
