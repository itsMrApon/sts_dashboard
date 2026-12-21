import 'server-only'
import { emailReplyAddress } from '@/lib/email/inboundEmail'
import { Platform } from '@prisma/client'
import { prismaClient } from '@/lib/prismaClient'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { emailSourceFor, isDeliverableEmail, sendPlainEmail } from '@/lib/email/sendEmail'
import { decryptedApiKey } from '@/lib/whatsapp/connection'
import { fillTemplate, KapsoError, sendTemplate, sendText } from '@/lib/whatsapp/kapso'
import { whatsAppTemplatesFor } from '@/lib/whatsapp/templates'
import { appendToConversation, appendToConversationById, readStoredMessages, type StoredMessage } from './conversationStore'
import { deleteDraft, toDraftView, type DraftView } from './drafts'
import { clipOutput, type ToolPart, type UiSurface } from './toolParts'

/**
 * Messages: one inbox for every conversation the business has, whatever the channel,
 * each linked to its lead (Lead → List) when the phone or email matches. Replies follow each
 * channel's rules: WhatsApp only within 24 hours of the customer's last message, email from the
 * creator's own mailbox. Instagram comment-to-DM runs in the creator's OpenReply (a partner app);
 * Instagram chats stored before that stay readable here, with no reply box.
 *
 * Storage: MessageConversation on the business room's WEB channel, keyed `whatsapp:<phone>`,
 * `instagram:<sender id>`, `email:<address>`, `offer:<slug>:<contact>`, a website session, or
 * `assistant:<id>` for a partner chat (the creator asking their connected apps, no customer).
 *
 * People, not channels: every conversation linked to the same lead shows as one thread,
 * `lead:<lead id>`, with all their emails, WhatsApp, website and project chats and calls
 * in one timeline. A reply goes out on the channel picked in the reply box (where they last wrote,
 * by default). Conversations with no lead stay one thread per channel.
 */

export type InboxSource = 'whatsapp' | 'website' | 'offer' | 'email' | 'instagram' | 'assistant'

export type InboxLead = { id: string; name: string; status: string }

export type InboxThread = {
  id: string
  source: InboxSource
  title: string
  preview: string
  lastAt: string | null
  /** The stored conversation (null only for a lead thread whose rows are gone). */
  conversationId: string | null
  /** A draft (by you, the AI, an agent or a lead match) is waiting to be sent. */
  hasDraft: boolean
  /** The last message is theirs: they are waiting for an answer. */
  needsReply: boolean
  aiPaused: boolean
  lead: InboxLead | null
  /** Where the conversation happened, e.g. the project an offer chat belongs to. */
  context: string | null
  /** Pinned to the top of the list. */
  pinned: boolean
  /** Archived and nothing newer since: hidden from the main list (Archived filter only). */
  archived: boolean
  /** The creator's own AI chat (a partner chat): they can rename it. */
  mine: boolean
  /** Its stored history can be deleted. */
  deletable: boolean
  /** The channels in it: one for a channel thread, every channel the person used for a lead thread. */
  channels: InboxSource[]
  /** A lead's own AI chat (`assistant:lead:<id>`): asked about them, and told what they said on a call. */
  leadNotes?: boolean
  /** "What your AI learned": it asks about one waiting memory at a time; the answer goes to the Brain. */
  memoryReview?: boolean
}

export type InboxMessage = {
  id: string
  /** `call`: a voice call with the AI (offer chats), shown as a card. */
  who: 'them' | 'ai' | 'you' | 'agent' | 'call'
  text: string
  subject?: string
  at: string | null
  call?: { durationSec: number | null; outcome: string | null; lines: { role: 'user' | 'agent'; text: string }[] }
  /** Lead threads: the channel it came or went on. */
  channel?: InboxSource
  /** The owner's AI chats: tools the answer called and UI it drew. */
  tools?: ToolPart[]
  ui?: UiSurface[]
  /** A lead's private AI chat: a Note habit the creator wrote about them (no AI reply). */
  habit?: true
}

/** A way to answer a person (lead threads): one per channel they can be reached on. */
export type ReplyChannel = {
  source: InboxSource
  /** The channel thread it sends through; null for an email to a lead who has no email thread yet. */
  threadId: string | null
  conversationId: string | null
  /** Their address or number on this channel, when known. */
  to: string | null
  canReply: boolean
  note: string | null
  replySubject?: string
  /** WhatsApp outside the 24-hour window: only an approved template can go (then they can answer). */
  template?: boolean
}

export type ThreadDetail = InboxThread & {
  draft: DraftView | null
  messages: InboxMessage[]
  canReply: boolean
  /** Why replying is not possible, or what to know before replying. */
  replyNote: string | null
  /** Emails: the subject a reply gets. */
  replySubject?: string
  /** Lead threads: every channel a reply can go on, and the one picked by default. */
  replyChannels?: ReplyChannel[]
  replyVia?: InboxSource
  /** Lead threads: their own AI chat, once it has been started. */
  notesThreadId?: string | null
  /** One conversation (not a lead's thread): its private side (Note habits, @sts) once it exists; the lead's AI chat for a lead. */
  aboutThreadId?: string | null
  /** Lead threads: their phone and email, shown at the top of the lead without waiting for its panel. */
  phone?: string | null
  email?: string | null
}

const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000
const THREAD_LIMIT = 150
const REPLY_MAX = 4000

const digits = (value: string | null | undefined) => (value ?? '').replace(/\D/g, '')
const phoneKey = (value: string | null | undefined) => digits(value).slice(-10)
const isUuid = (value: string) => /^[0-9a-f-]{36}$/i.test(value)

const LEAD_PREFIX = 'lead:'
/** The thread that holds every conversation with one lead. */
export const leadThreadId = (leadId: string) => `${LEAD_PREFIX}${leadId}`
const leadIdOf = (threadId: string) => {
  const id = threadId.startsWith(LEAD_PREFIX) ? threadId.slice(LEAD_PREFIX.length) : ''
  return isUuid(id) ? id : null
}
/** A lead's own AI chat: the stored conversation's key. */
const LEAD_NOTES_PREFIX = 'assistant:lead:'
export const leadNotesKey = (leadId: string) => `${LEAD_NOTES_PREFIX}${leadId}`
const leadIdOfNotes = (externalId: string) => {
  const id = externalId.startsWith(LEAD_NOTES_PREFIX) ? externalId.slice(LEAD_NOTES_PREFIX.length) : ''
  return isUuid(id) ? id : null
}
/**
 * A customer conversation's private side when they are not a lead: your Note habits and @sts
 * questions about them, never shown to them, and hidden from the list (it shows inside their chat).
 */
const ABOUT_PREFIX = 'assistant:about:'
const aboutChatKey = (conversationId: string) => `${ABOUT_PREFIX}${conversationId}`

/** Channels where the business's AI answers on its own (and you can take over). */
const AI_SOURCES = new Set<InboxSource>(['whatsapp', 'website', 'offer'])
const byLatest = (a: { lastAt: string | null }, b: { lastAt: string | null }) => ((a.lastAt ?? '') < (b.lastAt ?? '') ? 1 : -1)

function sourceOf(externalId: string): InboxSource {
  if (externalId.startsWith('whatsapp:')) return 'whatsapp'
  if (externalId.startsWith('instagram:')) return 'instagram'
  if (externalId.startsWith('email:')) return 'email'
  if (externalId.startsWith('offer:')) return 'offer'
  if (externalId.startsWith('assistant:')) return 'assistant'
  return 'website'
}

/* ------------------------------------------------------------------ leads */

type LeadIndex = { byPhone: Map<string, InboxLead>; byEmail: Map<string, InboxLead>; byId: Map<string, InboxLead> }

const leadView = (lead: { id: string; name: string; company: string | null; outboundStatus: string }): InboxLead => ({
  id: lead.id,
  name: lead.company || lead.name,
  status: lead.outboundStatus,
})

async function leadIndex(userId: string): Promise<LeadIndex> {
  const leads = await prismaClient.callIntelLead.findMany({
    where: { userId },
    orderBy: { updatedAt: 'desc' },
    take: 5000,
    select: { id: true, name: true, company: true, outboundStatus: true, phone: true, email: true },
  })
  const byPhone = new Map<string, InboxLead>()
  const byEmail = new Map<string, InboxLead>()
  const byId = new Map<string, InboxLead>()
  for (const lead of leads) {
    const view = leadView(lead)
    byId.set(lead.id, view)
    const p = phoneKey(lead.phone)
    if (p.length >= 7 && !byPhone.has(p)) byPhone.set(p, view)
    if (isDeliverableEmail(lead.email) && !byEmail.has(lead.email.toLowerCase())) byEmail.set(lead.email.toLowerCase(), view)
  }
  return { byPhone, byEmail, byId }
}

/* ---------------------------------------------------------- conversations */

async function ownedConversations(userId: string, filter: { id?: string; externalIds?: string[] } = {}) {
  const business = await getCreatorBusiness(userId)
  return prismaClient.messageConversation.findMany({
    where: {
      ...(filter.id ? { id: filter.id } : {}),
      ...(filter.externalIds ? { externalId: { in: filter.externalIds } } : {}),
      platform: Platform.WEB,
      channel: { OR: [{ userId }, ...(business ? [{ roomName: business.roomName }] : [])] },
    },
    orderBy: { updatedAt: 'desc' },
    take: filter.id ? 1 : THREAD_LIMIT,
    select: { id: true, externalId: true, messages: true, aiPausedAt: true, updatedAt: true, title: true, pinnedAt: true, archivedAt: true },
  })
}

type Conversation = Awaited<ReturnType<typeof ownedConversations>>[number]

/** The stored conversation behind a thread id: its own id, or an offer chat's key (Projects → Pipeline links). */
async function conversationFor(userId: string, threadId: string): Promise<Conversation | null> {
  if (threadId.startsWith('offer:')) {
    const [found] = await ownedConversations(userId, { externalIds: [threadId.slice(0, 128)] })
    return found ?? null
  }
  if (!isUuid(threadId)) return null
  const [found] = await ownedConversations(userId, { id: threadId })
  return found ?? null
}

/** `mine`: a partner chat, where the creator wrote the user turns and the assistant answered. */
function toInboxMessages(stored: StoredMessage[], prefix = '', mine = false): InboxMessage[] {
  return stored.map((m, i) => ({
    id: m.call ? `call:${m.call.transcriptId}` : `${prefix}${i}`,
    // A website call shows as a call card with its transcript.
    ...(m.call ? { call: { durationSec: m.call.durationSec, outcome: m.call.outcome, lines: m.call.lines } } : {}),
    who: m.call ? 'call' : m.role === 'user' ? (mine ? 'you' : 'them') : m.from === 'creator' ? 'you' : m.from === 'agent' ? 'agent' : 'ai',
    text: m.content,
    subject: m.subject,
    at: m.timestamp ?? null,
    // A project chat message that went by email or WhatsApp.
    ...(m.via ? { channel: m.via } : {}),
    ...(m.tools?.length ? { tools: m.tools } : {}),
    ...(m.ui?.length ? { ui: m.ui } : {}),
    ...(m.habit ? { habit: true as const } : {}),
  }))
}

/** Archived stays archived until a message newer than the archiving arrives (it comes back, like email). */
function isArchived(archivedAt: Date | null | undefined, lastAt: string | null) {
  if (!archivedAt) return false
  return !lastAt || new Date(lastAt).getTime() <= archivedAt.getTime()
}

function summarize(messages: InboxMessage[]) {
  const last = messages[messages.length - 1]
  return {
    preview: last ? (last.subject ? `${last.subject} · ${last.text}` : last.text).slice(0, 140) : '',
    lastAt: last?.at ?? null,
    needsReply: last?.who === 'them',
  }
}

/** Buyers and projects behind offer chats (`offer:<slug>:<contact id>`). */
async function contactsFor(userId: string, conversations: Conversation[]) {
  const offerIds = conversations.filter((c) => c.externalId.startsWith('offer:')).map((c) => c.externalId.split(':'))
  const ids = offerIds.map((parts) => parts[2]).filter((id): id is string => Boolean(id && isUuid(id)))
  const slugs = [...new Set(offerIds.map((parts) => parts[1]).filter((slug): slug is string => Boolean(slug)))]
  const [rows, offers] = await Promise.all([
    ids.length
      ? prismaClient.contact.findMany({ where: { userId, id: { in: ids } }, select: { id: true, name: true, email: true, phone: true } })
      : [],
    slugs.length ? prismaClient.webinar.findMany({ where: { slug: { in: slugs }, presenterId: userId }, select: { slug: true, title: true } }) : [],
  ])
  return Object.assign(new Map(rows.map((r) => [r.id, r])), { offers: new Map(offers.map((o) => [o.slug, o.title])) })
}

function describeConversation(c: Conversation, index: LeadIndex, contacts: Awaited<ReturnType<typeof contactsFor>>): InboxThread {
  const source = sourceOf(c.externalId)
  const key = c.externalId.slice(c.externalId.indexOf(':') + 1)
  let title = 'Website visitor'
  let lead: InboxLead | null = null
  let context: string | null = null
  if (source === 'whatsapp') {
    title = /^\d+$/.test(key) ? `+${key}` : 'WhatsApp contact'
    lead = index.byPhone.get(phoneKey(key)) ?? null
  } else if (source === 'email') {
    title = key
    lead = index.byEmail.get(key.toLowerCase()) ?? null
  } else if (source === 'assistant' && leadIdOfNotes(c.externalId)) {
    lead = index.byId.get(leadIdOfNotes(c.externalId)!) ?? null
    title = lead?.name ?? 'Lead'
  } else if (source === 'assistant') {
    const firstAsk = readStoredMessages(c.messages).find((m) => m.role === 'user')?.content.trim()
    title = c.title?.trim() || (firstAsk ? firstAsk.replace(/\s+/g, ' ').slice(0, 48) : 'New chat')
  } else if (source === 'offer') {
    const [, slug = '', contactId = ''] = c.externalId.split(':')
    const contact = contacts.get(contactId)
    title = contact?.name || contact?.email || contact?.phone || 'Buyer'
    context = contacts.offers.get(slug) ?? null
    lead =
      (contact?.email ? index.byEmail.get(contact.email.toLowerCase()) : undefined) ??
      (contact?.phone ? index.byPhone.get(phoneKey(contact.phone)) : undefined) ??
      null
  } else if (source === 'website') {
    // A form they sent says who they are: its name for the title, its email or phone for the lead.
    const answers = readStoredMessages(c.messages).flatMap((m) => m.form?.answers ?? [])
    const find = (pattern: RegExp) => answers.find((answer) => pattern.test(answer.label) && answer.value.trim())?.value.trim()
    const email = answers.map((answer) => answer.value.trim()).find((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
    const phone = find(/phone|mobile|whatsapp|ফোন|মোবাইল/iu)
    title = find(/name|নাম/iu)?.slice(0, 60) || email || 'Website visitor'
    lead = (email ? index.byEmail.get(email.toLowerCase()) : undefined) ?? (phone ? index.byPhone.get(phoneKey(phone)) : undefined) ?? null
  }
  const stored = readStoredMessages(c.messages)
  const summary = summarize(toInboxMessages(stored, '', source === 'assistant'))
  // A project chat also counts as email / WhatsApp once messages went that way.
  const vias = source === 'offer' ? [...new Set(stored.map((m) => m.via).filter((v): v is 'email' | 'whatsapp' => Boolean(v)))] : []
  return {
    id: c.id,
    conversationId: c.id,
    hasDraft: false,
    source,
    title: lead?.name ?? title,
    ...summary,
    // A partner chat never waits on a customer. One with no messages yet has no preview, so the list
    // skips it: a chat is only kept once its first message is sent.
    ...(source === 'assistant' ? { needsReply: false } : {}),
    aiPaused: Boolean(c.aiPausedAt),
    lead,
    context,
    pinned: Boolean(c.pinnedAt),
    archived: isArchived(c.archivedAt, summary.lastAt),
    mine: source === 'assistant' && !lead,
    deletable: true,
    channels: [source, ...vias],
    ...(source === 'assistant' && lead ? { leadNotes: true } : {}),
    ...(c.externalId === 'assistant:memory-review' ? { memoryReview: true, mine: false } : {}),
  }
}

/** Voice calls a buyer had with an offer's AI, as cards in the thread. */
async function offerCalls(userId: string, externalId: string): Promise<InboxMessage[]> {
  const [, slug, contactId] = externalId.split(':')
  if (!slug || !contactId) return []
  const calls = await prismaClient.callTranscript.findMany({
    where: { userId, roomName: { contains: `__offer__${slug}__${contactId.replace(/-/g, '').toLowerCase()}` } },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: { id: true, createdAt: true, duration: true, summary: true, outcome: true, transcript: true },
  })
  return calls.map((call) => ({
    id: `call:${call.id}`,
    who: 'call' as const,
    text: call.summary || 'Voice call',
    at: call.createdAt.toISOString(),
    call: {
      durationSec: call.duration,
      outcome: call.outcome,
      lines: transcriptLines(call.transcript),
    },
  }))
}

function transcriptLines(transcript: unknown): { role: 'user' | 'agent'; text: string }[] {
  return (Array.isArray(transcript) ? transcript : [])
    .filter(
      (line): line is { role: 'user' | 'agent'; text: string } =>
        !!line &&
        typeof line === 'object' &&
        ((line as { role?: string }).role === 'user' || (line as { role?: string }).role === 'agent') &&
        typeof (line as { text?: unknown }).text === 'string',
    )
    .map(({ role, text }) => ({ role, text }))
}

/* ------------------------------------------------------------------- read */

/**
 * What a thread's reply rules need to know about the creator's connections. Read once per request,
 * alongside the conversations: each lookup is a database round trip, and the database can be far
 * from the server (about 0.3 s each in production).
 */
type ReplyContext = { whatsAppConnected: boolean; canEmail: boolean }

async function replyContext(userId: string): Promise<ReplyContext> {
  const [whatsApp, email] = await Promise.all([decryptedApiKey(userId), emailSourceFor(userId)])
  return { whatsAppConnected: Boolean(whatsApp), canEmail: email === 'creator' }
}

const DRAFT_SELECT = { conversationId: true, kind: true, source: true, subject: true, body: true, note: true, updatedAt: true } as const

/** The channel threads that belong to one lead (their person thread). */
async function leadMembers(userId: string, leadId: string) {
  const [index, conversations] = await Promise.all([leadIndex(userId), ownedConversations(userId)])
  const contacts = await contactsFor(userId, conversations)
  return conversations
    .map((c) => describeConversation(c, index, contacts))
    .filter((t) => t.lead?.id === leadId && t.source !== 'assistant')
}

/** One list row for everything with a lead: the latest conversation leads the way. */
function personRow(lead: InboxLead, members: InboxThread[]): InboxThread {
  const sorted = [...members].sort(byLatest)
  const latest = sorted[0]!
  const withDraft = sorted.find((m) => m.hasDraft)
  return {
    ...latest,
    id: leadThreadId(lead.id),
    title: lead.name,
    conversationId: withDraft?.conversationId ?? latest.conversationId,
    hasDraft: Boolean(withDraft),
    aiPaused: members.some((m) => AI_SOURCES.has(m.source) && m.aiPaused),
    lead,
    context: null,
    pinned: members.some((m) => m.pinned),
    archived: members.every((m) => m.archived),
    mine: false,
    deletable: true,
    channels: [...new Set(sorted.flatMap((m) => m.channels))],
  }
}

export async function listInbox(userId: string): Promise<InboxThread[]> {
  // Independent reads go out together: every sequential query costs a full round trip.
  const [index, conversations] = await Promise.all([leadIndex(userId), ownedConversations(userId)])
  const [contacts, drafts] = await Promise.all([
    contactsFor(userId, conversations),
    prismaClient.messageDraft.findMany({
      where: { userId, conversationId: { in: conversations.map((c) => c.id) } },
      select: { conversationId: true, subject: true, body: true, updatedAt: true },
    }),
  ])
  const all = conversations.filter((c) => !c.externalId.startsWith(ABOUT_PREFIX)).map((c) => describeConversation(c, index, contacts))
  const draftBy = new Map(drafts.map((d) => [d.conversationId, d]))
  const rows = all
    .map((t) => {
      const draft = t.conversationId ? draftBy.get(t.conversationId) : undefined
      if (!draft) return t
      // A thread that only has a draft (a first email to a lead) shows the draft as its preview.
      return {
        ...t,
        hasDraft: true,
        preview: t.preview || `Draft: ${draft.subject ? `${draft.subject} · ` : ''}${draft.body}`.slice(0, 140),
        lastAt: t.lastAt && t.lastAt > draft.updatedAt.toISOString() ? t.lastAt : draft.updatedAt.toISOString(),
      }
    })
    .filter((t) => t.preview)

  // One row per person: everything linked to the same lead folds into their thread, their own AI
  // chat too (it keeps the row near the top while you work on them, but never shows them waiting).
  const people = new Map<string, InboxThread[]>()
  const notes = new Map<string, InboxThread>()
  const threads: InboxThread[] = []
  for (const t of rows) {
    if (t.leadNotes && t.lead) notes.set(t.lead.id, t)
    else if (!t.lead || t.source === 'assistant') threads.push(t)
    else people.set(t.lead.id, [...(people.get(t.lead.id) ?? []), t])
  }
  for (const [leadId, members] of people) {
    const row = personRow(members[0]!.lead!, members)
    const note = notes.get(leadId)
    notes.delete(leadId)
    threads.push(note && (note.lastAt ?? '') > (row.lastAt ?? '') ? { ...row, lastAt: note.lastAt } : row)
  }
  for (const note of notes.values()) {
    threads.push({ ...note, id: leadThreadId(note.lead!.id), mine: false, leadNotes: undefined, channels: [] })
  }
  return threads.sort(byLatest)
}

function windowNote(messages: InboxMessage[], channel: string): { open: boolean; note: string } {
  const lastTheirs = [...messages].reverse().find((m) => m.who === 'them' && !m.text.startsWith('Commented: '))
  const left = (lastTheirs?.at ? new Date(lastTheirs.at).getTime() : 0) + REPLY_WINDOW_MS - Date.now()
  if (left <= 0) {
    return {
      open: false,
      note: `${channel} only allows replies within 24 hours of their last message. They need to write to you again first.`,
    }
  }
  return { open: true, note: `Reply window: ${Math.max(1, Math.floor(left / 3_600_000))} h left.` }
}

export async function loadThread(userId: string, threadId: string): Promise<ThreadDetail | null> {
  const leadId = leadIdOf(threadId)
  if (leadId) return loadLeadThread(userId, leadId)
  const draftOf = (conversationId: string) => prismaClient.messageDraft.findFirst({ where: { userId, conversationId }, select: DRAFT_SELECT })
  // A conversation's own id is its draft's key: look both up at once (the userId keeps it the owner's).
  const [thread, early] = await Promise.all([loadThreadWithoutDraft(userId, threadId), isUuid(threadId) ? draftOf(threadId) : null])
  if (!thread) return null
  const draft = thread.conversationId === threadId ? early : thread.conversationId ? await draftOf(thread.conversationId) : null
  return { ...thread, draft: draft ? toDraftView(draft) : null, hasDraft: Boolean(draft) }
}

/**
 * A thread as Messages opens it: a link to one of a lead's conversations opens the lead's whole
 * thread, as the list shows it. Null when it is not (or no longer) the creator's.
 */
export async function openThread(userId: string, threadId: string): Promise<ThreadDetail | null> {
  if (typeof threadId !== 'string' || !threadId || threadId.length > 160) return null
  const thread = await loadThread(userId, threadId)
  if (thread?.lead && thread.source !== 'assistant' && !thread.replyChannels) {
    const person = await loadThread(userId, leadThreadId(thread.lead.id))
    if (person) return person
  }
  return thread
}

/** Calls with a lead (phone or the AI on a project); the ones already in one of their chats are skipped later. */
function leadCalls(userId: string, leadId: string) {
  return prismaClient.callTranscript.findMany({
    where: { userId, leadId },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: { id: true, createdAt: true, duration: true, summary: true, outcome: true, transcript: true },
  })
}

function leadCallMessages(calls: Awaited<ReturnType<typeof leadCalls>>, seen: Set<string>): InboxMessage[] {
  return calls
    .filter((call) => !seen.has(call.id))
    .map((call) => ({
      id: `call:${call.id}`,
      who: 'call' as const,
      text: call.summary || 'Voice call',
      at: call.createdAt.toISOString(),
      call: { durationSec: call.duration, outcome: call.outcome, lines: transcriptLines(call.transcript) },
    }))
}

/**
 * Everything with one lead: each of their conversations (emails, WhatsApp, Instagram, website and
 * project chats) and calls in one timeline, and every channel a reply can go on.
 */
async function loadLeadThread(userId: string, leadId: string): Promise<ThreadDetail | null> {
  // One batch of reads, then the conversations already read are turned into the timeline: no
  // conversation is fetched twice (this used to be a dozen queries one after another).
  const [index, row, conversations, notesRows, ctx, calls] = await Promise.all([
    leadIndex(userId),
    prismaClient.callIntelLead.findFirst({
      where: { id: leadId, userId },
      select: { id: true, name: true, company: true, outboundStatus: true, email: true, phone: true },
    }),
    ownedConversations(userId),
    ownedConversations(userId, { externalIds: [leadNotesKey(leadId)] }),
    replyContext(userId),
    leadCalls(userId, leadId),
  ])
  if (!row) return null
  const lead = leadView(row)
  const contacts = await contactsFor(userId, conversations)
  const memberRows = conversations
    .map((conversation) => ({ conversation, thread: describeConversation(conversation, index, contacts) }))
    .filter(({ thread }) => thread.lead?.id === leadId && thread.source !== 'assistant')
  const members = memberRows.map((m) => m.thread)
  const details = (await Promise.all(memberRows.map((m) => threadDetailOf(userId, m.conversation, m.thread, ctx)))).sort(byLatest)

  const messages: InboxMessage[] = []
  const seenCalls = new Set<string>()
  for (const d of details) {
    for (const m of d.messages) {
      if (m.id.startsWith('call:')) seenCalls.add(m.id.slice('call:'.length))
      messages.push({ ...m, id: `${d.id}:${m.id}`, channel: m.channel ?? d.source })
    }
  }
  messages.push(...leadCallMessages(calls, seenCalls))
  messages.sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''))

  // One way to answer per channel: the most recent conversation on it.
  const replyChannels: ReplyChannel[] = []
  for (const d of details) {
    if (replyChannels.some((c) => c.source === d.source)) continue
    replyChannels.push({
      source: d.source,
      threadId: d.id,
      conversationId: d.conversationId,
      to: null,
      canReply: d.canReply,
      note: d.replyNote,
      replySubject: d.replySubject,
    })
  }
  // WhatsApp: past the 24-hour window (or before they ever wrote), only an approved template can go.
  const { whatsAppConnected, canEmail } = ctx
  const waNumber = digits(row.phone)
  const waTemplateNote = 'More than 24 hours since they last wrote on WhatsApp (or they never have), so WhatsApp only allows an approved template. Once they answer, you can write freely.'
  const email = isDeliverableEmail(row.email) ? row.email.toLowerCase() : null

  // A project attendee: email and WhatsApp go through their project chat (the newest), so the
  // project's AI sees what you wrote and their answers come back to the same chat.
  const hub = details.find((d) => d.source === 'offer')
  if (hub) {
    for (const source of ['email', 'whatsapp'] as const) {
      const at = replyChannels.findIndex((c) => c.source === source)
      if (at >= 0) replyChannels.splice(at, 1)
    }
    if (waNumber.length >= 8) {
      const window = windowNote(messages.filter((m) => m.channel === 'whatsapp'), 'WhatsApp')
      replyChannels.push({
        source: 'whatsapp',
        threadId: hub.id,
        conversationId: hub.conversationId,
        to: row.phone,
        canReply: whatsAppConnected,
        ...(whatsAppConnected && !window.open ? { template: true } : {}),
        note: !whatsAppConnected
          ? 'Connect WhatsApp in Integrations to message them.'
          : window.open
            ? `${window.note} Goes into their project chat; replying takes it over from the AI.`
            : waTemplateNote,
      })
    }
    if (email) {
      const lastSubject = [...messages].reverse().find((m) => m.channel === 'email' && m.subject)?.subject
      replyChannels.push({
        source: 'email',
        threadId: hub.id,
        conversationId: hub.conversationId,
        to: email,
        canReply: canEmail,
        note: canEmail ? 'Goes into their project chat; replying takes it over from the AI.' : 'Connect your email in Integrations to send from your own address.',
        replySubject: lastSubject ? `Re: ${lastSubject.replace(/^(re:\s*)+/i, '')}` : 'Hello',
      })
    }
  }

  const waChannel = replyChannels.find((c) => c.source === 'whatsapp')
  if (waChannel && whatsAppConnected && !waChannel.canReply) {
    Object.assign(waChannel, { canReply: true, template: true, note: waTemplateNote })
  }
  if (!waChannel && waNumber.length >= 8) {
    replyChannels.push({
      source: 'whatsapp',
      threadId: null,
      conversationId: null,
      to: row.phone,
      canReply: whatsAppConnected,
      template: true,
      note: whatsAppConnected ? waTemplateNote : 'Connect WhatsApp in Integrations to message them.',
    })
  }

  // A lead with an email address can always be emailed, even before any email thread exists.
  if (!replyChannels.some((c) => c.source === 'email') && email) {
    replyChannels.push({
      source: 'email',
      threadId: null,
      conversationId: null,
      to: email,
      canReply: canEmail,
      note: canEmail ? null : 'Connect your email in Integrations to send from your own address.',
      replySubject: 'Hello',
    })
  }
  for (const c of replyChannels) {
    if (c.source === 'email') c.to = email ?? details.find((d) => d.id === c.threadId)?.title ?? null
    if (c.source === 'whatsapp') c.to = row.phone
  }

  // The draft waiting in any of their conversations (the newest), and the channel it is for.
  const conversationIds = replyChannels.map((c) => c.conversationId).filter((id): id is string => Boolean(id))
  const draft = conversationIds.length
    ? await prismaClient.messageDraft.findFirst({
        where: { userId, conversationId: { in: conversationIds } },
        orderBy: { updatedAt: 'desc' },
        select: DRAFT_SELECT,
      })
    : null

  // Reply where they last wrote (if you can write freely there), else by email, else wherever is
  // open; a WhatsApp template only when nothing else is.
  const lastTheirs = [...messages].reverse().find((m) => m.who === 'them' && m.channel)
  const free = (source?: InboxSource) => replyChannels.find((c) => c.source === source && c.canReply && !c.template)
  // A project chat carries several channels: a draft with a subject is an email, else where they last wrote.
  const draftChannels = draft ? replyChannels.filter((c) => c.conversationId === draft.conversationId) : []
  const draftVia =
    draftChannels.length > 1
      ? draftChannels.find((c) => (draft?.subject ? c.source === 'email' : c.source !== 'email' && c.source === lastTheirs?.channel)) ??
        draftChannels.find((c) => (draft?.subject ? c.source === 'email' : c.source === 'offer'))
      : draftChannels[0]
  const via =
    draftVia ??
    free(lastTheirs?.channel) ??
    free('email') ??
    replyChannels.find((c) => c.canReply && !c.template) ??
    replyChannels.find((c) => c.canReply) ??
    replyChannels[0]

  const summary = summarize(messages)
  return {
    id: leadThreadId(leadId),
    source: via?.source ?? 'email',
    channels: [...new Set(details.flatMap((d) => d.channels))],
    title: lead.name,
    ...summary,
    conversationId: draft?.conversationId ?? via?.conversationId ?? null,
    hasDraft: Boolean(draft),
    aiPaused: details.some((d) => AI_SOURCES.has(d.source) && d.aiPaused),
    lead,
    context: null,
    pinned: members.some((m) => m.pinned),
    archived: members.length > 0 && members.every((m) => m.archived),
    mine: false,
    deletable: true,
    messages,
    canReply: Boolean(via?.canReply),
    replyNote: via?.note ?? (replyChannels.length ? null : 'There is no way to reach them yet: add their email in Lead → List.'),
    replySubject: via?.replySubject,
    replyChannels,
    replyVia: via?.source,
    draft: draft ? toDraftView(draft) : null,
    notesThreadId: notesRows[0]?.id ?? null,
    phone: row.phone?.trim() || null,
    email,
  }
}

async function loadThreadWithoutDraft(userId: string, threadId: string): Promise<Omit<ThreadDetail, 'draft'> | null> {
  // A uuid thread is its conversation's id, so its private side is looked up at the same time.
  const [index, conversation, ctx, aboutRows] = await Promise.all([
    leadIndex(userId),
    conversationFor(userId, threadId),
    replyContext(userId),
    isUuid(threadId) ? ownedConversations(userId, { externalIds: [aboutChatKey(threadId)] }) : Promise.resolve(null),
  ])
  if (!conversation) return null
  const contacts = await contactsFor(userId, [conversation])
  const detail = await threadDetailOf(userId, conversation, describeConversation(conversation, index, contacts), ctx)
  if (detail.source === 'assistant') return detail
  // Their private side: the lead's AI chat when they are a lead, else this conversation's own.
  const about = detail.lead
    ? await ownedConversations(userId, { externalIds: [leadNotesKey(detail.lead.id)] })
    : (aboutRows ?? (await ownedConversations(userId, { externalIds: [aboutChatKey(conversation.id)] })))
  return { ...detail, aboutThreadId: about[0]?.id ?? null }
}

/** One conversation's messages and reply rules, from a row already read. */
async function threadDetailOf(
  userId: string,
  conversation: Conversation,
  thread: InboxThread,
  ctx: ReplyContext,
): Promise<Omit<ThreadDetail, 'draft'>> {
  const stored = readStoredMessages(conversation.messages)
  const messages = toInboxMessages(stored, '', thread.source === 'assistant')
  if (thread.source === 'assistant') {
    const replyNote = thread.leadNotes
      ? 'Only you see this. Note habits for their AI, or ask @sts about them.'
      : thread.memoryReview
        ? 'Keep, drop, or type the right version. It goes to Brain → Memory.'
        : 'Ask sts anything; name an app (n8n, Medusa…) to use it. Changes wait for you to allow them.'
    return { ...thread, messages: await withAgentRequestStates(userId, messages), canReply: true, replyNote }
  }
  if (thread.source === 'instagram') {
    return { ...thread, messages, canReply: false, replyNote: 'Instagram replies now run in your OpenReply (Integrations → Partner apps).' }
  }
  if (thread.source === 'offer') {
    messages.push(...(await offerCalls(userId, conversation.externalId)))
    messages.sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''))
  }

  if (thread.source === 'whatsapp') {
    if (!ctx.whatsAppConnected) return { ...thread, messages, canReply: false, replyNote: 'Connect WhatsApp in Integrations to reply.' }
    const window = windowNote(messages, 'WhatsApp')
    return { ...thread, messages, canReply: window.open, replyNote: window.open ? `${window.note} Replying takes the chat over from the AI.` : window.note }
  }
  if (thread.source === 'email') {
    const lastSubject = [...stored].reverse().find((m) => m.subject)?.subject
    const replySubject = lastSubject ? (/^re:/i.test(lastSubject) ? lastSubject : `Re: ${lastSubject}`) : 'Hello'
    if (!ctx.canEmail) {
      return { ...thread, messages, canReply: false, replyNote: 'Connect your email in Integrations to send from your own address.', replySubject }
    }
    return { ...thread, messages, canReply: true, replyNote: 'Sent from your mailbox; their answer arrives in your email inbox.', replySubject }
  }
  return { ...thread, messages, canReply: true, replyNote: 'They see your reply in their chat when they come back. Replying takes the chat over from the AI.' }
}

/* ------------------------------------------------------------------ write */

async function logLeadActivity(userId: string, leadId: string, note: string) {
  const lead = await prismaClient.callIntelLead.findFirst({ where: { id: leadId, userId }, select: { outboundStatus: true } })
  if (!lead) return
  await prismaClient.leadActivity.create({
    data: { userId, leadId, type: lead.outboundStatus === 'NEW' ? 'APPROACH' : 'FOLLOW_UP', note: note.slice(0, 500) },
  })
  if (lead.outboundStatus === 'NEW') await prismaClient.callIntelLead.update({ where: { id: leadId }, data: { outboundStatus: 'ON_PROCESS' } })
}

/** The channel a lead thread's reply goes on: the one asked for, or the thread's default. */
export function replyChannelOf(thread: ThreadDetail, via?: string) {
  const channels = thread.replyChannels ?? []
  return channels.find((c) => c.source === via) ?? channels.find((c) => c.source === thread.replyVia) ?? null
}

/** Sends a reply on the thread's channel (for a lead thread: the channel picked) and stores it. */
export async function sendInboxReply(
  userId: string,
  threadId: string,
  input: { text: string; subject?: string; from?: 'creator' | 'agent'; via?: string },
) {
  const leadId = leadIdOf(threadId)
  if (leadId) {
    const thread = await loadLeadThread(userId, leadId)
    if (!thread) throw new Error('That conversation is gone.')
    const channel = replyChannelOf(thread, input.via)
    if (!channel) throw new Error(thread.replyNote ?? 'There is no way to reach them yet.')
    if (!channel.canReply) throw new Error(channel.note ?? 'You can’t reply on this channel now.')
    if (channel.template) throw new Error(channel.note ?? 'WhatsApp only allows an approved template now.')
    if (channel.threadId) await sendInboxReplyNow(userId, channel.threadId, { ...input, via: channel.source })
    else if (channel.source === 'email' && channel.to) {
      await sendNewEmail(userId, { to: channel.to, subject: input.subject || channel.replySubject || 'Hello', text: input.text, from: input.from ?? 'creator' })
    } else throw new Error('There is no way to reach them on this channel.')
    // The draft in the box was this message, whichever of their conversations held it.
    const ids = (thread.replyChannels ?? []).map((c) => c.conversationId).filter((id): id is string => Boolean(id))
    if (ids.length) await prismaClient.messageDraft.deleteMany({ where: { userId, conversationId: { in: ids } } })
    return
  }
  await sendInboxReplyNow(userId, threadId, input)
  // Sent: the draft it came from is done.
  const thread = await loadThreadWithoutDraft(userId, threadId)
  if (thread?.conversationId) await deleteDraft(userId, thread.conversationId)
}

async function sendInboxReplyNow(
  userId: string,
  threadId: string,
  input: { text: string; subject?: string; from?: 'creator' | 'agent'; via?: string },
) {
  const from = input.from ?? 'creator'
  const text = input.text.trim().slice(0, REPLY_MAX)
  if (!text) throw new Error('Write a message first.')
  const thread = await loadThread(userId, threadId)
  if (!thread) throw new Error('That conversation is gone.')
  if (!thread.canReply) throw new Error(thread.replyNote ?? 'You can’t reply on this channel now.')
  const business = await getCreatorBusiness(userId)
  if (!business) throw new Error('Set up your business first.')
  const now = new Date().toISOString()
  const who = from === 'agent' ? 'Your AI agent' : 'You'

  if (thread.source === 'assistant') throw new Error('Partner chats are answered by the partner assistant.')
  const [conversation] = await ownedConversations(userId, { id: thread.id })
  if (!conversation) throw new Error('That conversation is gone.')
  const externalId = conversation.externalId

  if (thread.source === 'email') {
    const to = externalId.slice('email:'.length)
    const subject = (input.subject?.trim() || thread.replySubject || 'Hello').slice(0, 200)
    const sent = await sendPlainEmail({ userId, to, subject, text, fromName: business.name })
    if (!sent) throw new Error('The email could not be sent. Check your email connection.')
    await appendToConversationById(conversation.id, [{ role: 'assistant', from, content: text, subject, timestamp: now }])
    if (thread.lead) await logLeadActivity(userId, thread.lead.id, `${who} emailed: ${subject}`)
    return
  }

  if (thread.source === 'offer' && (input.via === 'email' || input.via === 'whatsapp')) {
    await sendThroughProjectChat(userId, thread, conversation, { text, subject: input.subject, from, via: input.via, businessName: business.name })
    return
  }

  if (thread.source === 'whatsapp') {
    const connection = await decryptedApiKey(userId)
    if (!connection) throw new Error('Connect WhatsApp in Integrations to reply.')
    const key = externalId.slice('whatsapp:'.length)
    await sendText({ ...connection, to: /^\d+$/.test(key) ? { phone: key } : { userId: key }, body: text })
  }
  // The conversation's own room: an offer chat may live on the project's AI agent, not the business one.
  await appendToConversationById(conversation.id, [{ role: 'assistant', from, content: text, timestamp: now }], { pause: true })
  if (thread.lead) {
    await logLeadActivity(userId, thread.lead.id, `${who} replied on ${thread.source === 'whatsapp' ? 'WhatsApp' : 'the chat'}: ${text}`)
  }
}

/**
 * A project attendee answered by email or WhatsApp from Messages: it goes out on that channel and
 * into their project chat (tagged), and the chat is taken over from the AI like any reply.
 */
async function sendThroughProjectChat(
  userId: string,
  thread: ThreadDetail,
  conversation: Conversation,
  input: { text: string; subject?: string; from: 'creator' | 'agent'; via: 'email' | 'whatsapp'; businessName: string },
) {
  const contactId = conversation.externalId.match(/^offer:[a-z0-9-]{1,80}:([0-9a-f-]{36})$/)?.[1]
  const contact = contactId
    ? await prismaClient.contact.findFirst({ where: { id: contactId, userId }, select: { email: true, phone: true } })
    : null
  if (!contact) throw new Error('This project chat has no contact to write to.')
  const stored = readStoredMessages(conversation.messages)
  const timestamp = new Date().toISOString()
  const who = input.from === 'agent' ? 'Your AI agent' : 'You'

  if (input.via === 'email') {
    if (!isDeliverableEmail(contact.email)) throw new Error('They signed up without an email address.')
    const lastEmail = [...stored].reverse().find((m) => m.via === 'email' && m.role === 'user')
    const subject = (input.subject?.trim() || 'Hello').slice(0, 200)
    const sent = await sendPlainEmail({
      userId,
      to: contact.email,
      subject,
      text: input.text,
      fromName: input.businessName,
      replyTo: await emailReplyAddress(userId),
      inReplyTo: lastEmail?.messageId,
    })
    if (!sent) throw new Error('The email could not be sent. Check your email connection.')
    await appendToConversationById(conversation.id, [{ role: 'assistant', from: input.from, content: input.text, subject, via: 'email', timestamp }], { pause: true })
    if (thread.lead) await logLeadActivity(userId, thread.lead.id, `${who} emailed: ${subject}`)
    return
  }

  const connection = await decryptedApiKey(userId)
  if (!connection) throw new Error('Connect WhatsApp in Integrations to reply.')
  const to = digits(contact.phone)
  if (to.length < 8) throw new Error('They signed up without a WhatsApp number.')
  if (!windowNote(thread.messages.filter((m) => m.channel === 'whatsapp'), 'WhatsApp').open) {
    throw new Error('More than 24 hours since they last wrote on WhatsApp, so only an approved template can go.')
  }
  await sendText({ ...connection, to: { phone: to }, body: input.text })
  await appendToConversationById(conversation.id, [{ role: 'assistant', from: input.from, content: input.text, via: 'whatsapp', timestamp }], { pause: true })
  if (thread.lead) await logLeadActivity(userId, thread.lead.id, `${who} replied on WhatsApp: ${input.text}`)
}

/**
 * Starts (or reopens) a WhatsApp chat with a lead: sends one of the creator's approved templates
 * with its blanks filled in, and keeps the text it sent in their WhatsApp conversation.
 */
export async function sendLeadWhatsAppTemplate(
  userId: string,
  threadId: string,
  input: { name: string; language: string; values: Record<string, string> },
) {
  const leadId = leadIdOf(threadId)
  if (!leadId) throw new Error('Templates are for a lead’s WhatsApp.')
  const thread = await loadLeadThread(userId, leadId)
  const channel = thread?.replyChannels?.find((c) => c.source === 'whatsapp')
  if (!thread || !channel) throw new Error('There is no WhatsApp number for them.')
  if (!channel.canReply) throw new Error(channel.note ?? 'Connect WhatsApp in Integrations first.')
  const connection = await decryptedApiKey(userId)
  if (!connection) throw new Error('Connect WhatsApp in Integrations first.')
  const template = (await whatsAppTemplatesFor(userId)).find((t) => t.name === input.name && t.language === input.language)
  if (!template) throw new Error('That template is not approved on your WhatsApp number any more.')
  const missing = template.params.filter((key) => !input.values[key]?.trim())
  if (missing.length) throw new Error('Fill in every blank in the template first.')

  // Their number: the WhatsApp chat's own key when it is a number, else the lead's phone.
  const [conversation] = channel.conversationId ? await ownedConversations(userId, { id: channel.conversationId }) : []
  const key = conversation?.externalId.slice('whatsapp:'.length) ?? ''
  const to = /^\d{8,15}$/.test(key) ? key : digits(channel.to)
  if (to.length < 8) throw new Error('Their phone number is not complete.')
  try {
    await sendTemplate({ apiKey: connection.apiKey, phoneNumberId: connection.phoneNumberId, to, template, values: input.values })
  } catch (error) {
    if (error instanceof KapsoError) throw new Error(`WhatsApp did not take it (${error.status}): ${error.message}`)
    throw error
  }
  const text = [template.header, fillTemplate(template.body, input.values), template.footer].filter(Boolean).join('\n\n')
  const timestamp = new Date().toISOString()
  // A project attendee's template goes into their project chat, tagged WhatsApp.
  const via = conversation?.externalId.startsWith('offer:') ? ({ via: 'whatsapp' } as const) : {}
  if (conversation) await appendToConversationById(conversation.id, [{ role: 'assistant', from: 'creator', content: text, timestamp, ...via }])
  else {
    const business = await getCreatorBusiness(userId)
    if (!business) throw new Error('Set up your business first.')
    await appendToConversation({ roomName: business.roomName, userId, externalId: `whatsapp:${to}`, messages: [{ role: 'assistant', from: 'creator', content: text, timestamp }] })
  }
  await logLeadActivity(userId, leadId, `You sent the WhatsApp template “${template.name}”`)
}

export async function setThreadAiPaused(userId: string, threadId: string, paused: boolean) {
  const leadId = leadIdOf(threadId)
  if (leadId) {
    // A person: the AI goes quiet (or answers again) everywhere it answers them on its own.
    const members = (await leadMembers(userId, leadId)).filter((m) => AI_SOURCES.has(m.source) && m.conversationId)
    if (!members.length) throw new Error('The AI does not answer them on any channel.')
    await prismaClient.messageConversation.updateMany({
      where: { id: { in: members.map((m) => m.conversationId!) } },
      data: { aiPausedAt: paused ? new Date() : null },
    })
    return
  }
  const conversation = await conversationFor(userId, threadId)
  if (!conversation) throw new Error('That conversation is gone.')
  await prismaClient.messageConversation.update({ where: { id: conversation.id }, data: { aiPausedAt: paused ? new Date() : null } })
}

/**
 * A new email from the creator's own mailbox, to any address: starts (or continues) that address's
 * thread. When the address belongs to one of their leads, it is logged on the lead too.
 */
export async function sendNewEmail(userId: string, input: { to: string; subject: string; text: string; from: 'creator' | 'agent' }) {
  const to = input.to.trim().toLowerCase()
  if (!isDeliverableEmail(to) || to.length > 254) throw new Error('That is not an email address.')
  if ((await emailSourceFor(userId)) !== 'creator') throw new Error('Connect your email in Integrations to send from your own address.')
  const business = await getCreatorBusiness(userId)
  if (!business) throw new Error('Set up your business first.')
  const subject = input.subject.trim().slice(0, 200)
  const text = input.text.trim().slice(0, 10_000)
  if (!subject || !text) throw new Error('Write a subject and a message.')
  const sent = await sendPlainEmail({ userId, to, subject, text, fromName: business.name })
  if (!sent) throw new Error('The email could not be sent. Check your email connection.')
  const conversation = await appendToConversation({
    roomName: business.roomName,
    userId,
    externalId: `email:${to}`,
    messages: [{ role: 'assistant', from: input.from, content: text, subject, timestamp: new Date().toISOString() }],
  })
  const lead = await prismaClient.callIntelLead.findFirst({
    where: { userId, email: { equals: to, mode: 'insensitive' } },
    orderBy: { updatedAt: 'desc' },
    select: { id: true },
  })
  if (lead) await logLeadActivity(userId, lead.id, `${input.from === 'agent' ? 'Your AI agent' : 'You'} emailed: ${subject}`)
  return { threadId: conversation.id, to }
}

/* ------------------------------------------------------------ partner chats */

/** Starts a partner chat (asking the apps connected in Integrations). It lists like any conversation. */
export async function createAssistantChat(userId: string): Promise<{ threadId: string }> {
  const business = await getCreatorBusiness(userId)
  if (!business) throw new Error('Set up your business first.')
  const conversation = await appendToConversation({
    roomName: business.roomName,
    userId,
    externalId: `assistant:${crypto.randomUUID()}`,
    messages: [],
  })
  return { threadId: conversation.id }
}

/** A lead's own AI chat, made the first time it is used. Returns its id, or null for another's lead. */
export async function ensureLeadNotesChat(userId: string, leadId: string): Promise<string | null> {
  if (!isUuid(leadId)) return null
  const owned = await prismaClient.callIntelLead.findFirst({ where: { id: leadId, userId }, select: { id: true } })
  if (!owned) return null
  const [existing] = await ownedConversations(userId, { externalIds: [leadNotesKey(leadId)] })
  if (existing) return existing.id
  const business = await getCreatorBusiness(userId)
  if (!business) throw new Error('Set up your business first.')
  const conversation = await appendToConversation({ roomName: business.roomName, userId, externalId: leadNotesKey(leadId), messages: [] })
  return conversation.id
}

/** The private side of one customer conversation (someone who is not a lead), made the first time it is used. */
async function ensureAboutChat(userId: string, threadId: string): Promise<string | null> {
  const conversation = await conversationFor(userId, threadId)
  if (!conversation || conversation.externalId.startsWith('assistant:')) return null
  const [existing] = await ownedConversations(userId, { externalIds: [aboutChatKey(conversation.id)] })
  if (existing) return existing.id
  const business = await getCreatorBusiness(userId)
  if (!business) throw new Error('Set up your business first.')
  const created = await appendToConversation({ roomName: business.roomName, userId, externalId: aboutChatKey(conversation.id), messages: [] })
  return created.id
}

/** A customer's private chat (their lead's AI chat, or the private side of their conversation), made if needed. */
export async function openPrivateChat(userId: string, target: { leadId: string } | { threadId: string }) {
  const id = 'leadId' in target ? await ensureLeadNotesChat(userId, target.leadId) : await ensureAboutChat(userId, target.threadId)
  if (!id) throw new Error('That conversation is gone.')
  const chat = await loadThread(userId, id)
  if (!chat) throw new Error('That conversation is gone.')
  return chat
}

/**
 * Note habits: a rule about how to treat this customer ("prefers WhatsApp after 6pm", "never push
 * the premium plan"), saved in their private chat with no AI reply. Only the creator sees it; the
 * customer's AI follows it (lib/leads/habits). Returns that chat.
 */
export async function saveCustomerHabit(userId: string, target: { leadId: string } | { threadId: string }, rawText: string) {
  // Bangla and every other script stay exactly as typed.
  const text = rawText.trim().slice(0, REPLY_MAX)
  if (!text) throw new Error('Write the habit first.')
  const chat = await openPrivateChat(userId, target)
  await appendToConversationById(chat.id, [{ role: 'user', from: 'creator', content: text, habit: true, timestamp: new Date().toISOString() }])
  return loadThread(userId, chat.id)
}

/* ------------------------------------------------------------ list state */


/** Every stored conversation in a lead's thread: theirs, and their AI chat. */
async function leadConversationIds(userId: string, leadId: string): Promise<string[]> {
  const [members, notes] = await Promise.all([
    leadMembers(userId, leadId),
    ownedConversations(userId, { externalIds: [leadNotesKey(leadId)] }),
  ])
  return [...members.map((m) => m.id), ...notes.map((n) => n.id)]
}

/** Pin, archive (or bring back) a thread, or rename one of the creator's own AI chats. */
export async function setThreadState(
  userId: string,
  threadId: string,
  input: { pinned?: boolean; archived?: boolean; title?: string | null },
) {
  const leadId = leadIdOf(threadId)
  if (leadId) {
    if (input.title !== undefined) throw new Error('Only your own chats can be renamed.')
    // A person: every one of their conversations (and their AI chat) pins or archives together.
    const ids = await leadConversationIds(userId, leadId)
    if (!ids.length) throw new Error('That conversation is gone.')
    for (const id of ids) await setThreadState(userId, id, input)
    return
  }
  const conversation = await conversationFor(userId, threadId)
  if (!conversation) throw new Error('That conversation is gone.')
  const data: { pinnedAt?: Date | null; archivedAt?: Date | null; title?: string | null } = {}
  if (input.pinned !== undefined) data.pinnedAt = input.pinned ? new Date() : null
  if (input.archived !== undefined) {
    data.archivedAt = input.archived ? new Date() : null
    // An archived chat leaves the pinned group too.
    if (input.archived) data.pinnedAt = null
  }
  if (input.title !== undefined) {
    if (!conversation.externalId.startsWith('assistant:')) throw new Error('Only your own chats can be renamed.')
    data.title = input.title?.replace(/\s+/g, ' ').trim().slice(0, 120) || null
  }
  // updatedAt is left alone: pinning or archiving is not activity and must not reorder the list.
  await prismaClient.messageConversation.update({ where: { id: conversation.id }, data: { ...data, updatedAt: conversation.updatedAt } })
}

/**
 * Deletes a conversation's history from STS (and its draft): an AI chat, or a customer thread. Nothing
 * is unsent; if the customer writes again, a new thread starts.
 */
export async function deleteThread(userId: string, threadId: string) {
  const leadId = leadIdOf(threadId)
  if (leadId) {
    // A person: every one of their conversations goes, and their AI chat.
    for (const id of await leadConversationIds(userId, leadId)) await deleteThread(userId, id)
    return
  }
  const conversation = await conversationFor(userId, threadId)
  if (!conversation) return
  // Deleting a scheduled /ai job's chat stops the job too.
  await prismaClient.aiSchedule.deleteMany({ where: { userId, threadId: conversation.id } })
  // Its private side (Note habits, @sts) goes with it.
  const about = await ownedConversations(userId, { externalIds: [aboutChatKey(conversation.id)] })
  await prismaClient.messageConversation.deleteMany({ where: { id: { in: [conversation.id, ...about.map((c) => c.id)] } } })
}

/**
 * Saves one turn of an AI chat: what the creator asked (if anything) and the answer, with the tools
 * it called and the UI it drew. Tools and UI come only from the server (the AI routes), never from
 * the browser: an approval runs exactly the call saved here.
 */
export async function saveAssistantTurn(
  userId: string,
  threadId: string,
  input: { ask?: string; reply: string; tools?: ToolPart[]; ui?: UiSurface[] },
) {
  if (!isUuid(threadId)) throw new Error('That conversation is gone.')
  const [conversation] = await ownedConversations(userId, { id: threadId })
  if (!conversation || !conversation.externalId.startsWith('assistant:')) throw new Error('That conversation is gone.')
  const now = new Date().toISOString()
  const messages: StoredMessage[] = []
  const ask = input.ask?.trim().slice(0, REPLY_MAX)
  if (ask) messages.push({ role: 'user', from: 'creator', content: ask, timestamp: now })
  const reply = input.reply.trim().slice(0, 20_000)
  const tools = input.tools?.length ? input.tools : undefined
  const ui = input.ui?.length ? input.ui : undefined
  if (reply || tools || ui) messages.push({ role: 'assistant', content: reply, timestamp: now, ...(tools ? { tools } : {}), ...(ui ? { ui } : {}) })
  if (messages.length) await appendToConversationById(conversation.id, messages)
}

/** One tool call saved in an AI chat, found by its id. */
export async function findAssistantToolPart(userId: string, threadId: string, toolId: string) {
  if (!isUuid(threadId)) return null
  const [conversation] = await ownedConversations(userId, { id: threadId })
  if (!conversation || !conversation.externalId.startsWith('assistant:')) return null
  const part = readStoredMessages(conversation.messages)
    .flatMap((m) => m.tools ?? [])
    .find((t) => t.id === toolId)
  return part ? { conversationId: conversation.id, part } : null
}

/**
 * Changes one saved tool call, only while it is still in `from` (so two clicks on Allow run it once).
 * Returns false when it had already moved on.
 */
export async function updateAssistantToolPart(
  conversationId: string,
  toolId: string,
  from: ToolPart['state'],
  patch: Partial<ToolPart>,
): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await prismaClient.messageConversation.findUnique({ where: { id: conversationId }, select: { messages: true, updatedAt: true } })
    if (!row) return false
    const stored = readStoredMessages(row.messages)
    let found = false
    const next = stored.map((m) => {
      if (!m.tools?.some((t) => t.id === toolId && t.state === from)) return m
      found = true
      return { ...m, tools: m.tools.map((t) => (t.id === toolId ? { ...t, ...patch } : t)) }
    })
    if (!found) return false
    // Written only if nothing else wrote this chat since it was read.
    const written = await prismaClient.messageConversation.updateMany({
      where: { id: conversationId, updatedAt: row.updatedAt },
      data: { messages: next as object[] },
    })
    if (written.count === 1) return true
  }
  return false
}

/** An /ai change answered in Notifications instead of in the chat: show it as it is now. */
async function withAgentRequestStates(userId: string, messages: InboxMessage[]): Promise<InboxMessage[]> {
  const waiting = messages.flatMap((m) =>
    (m.tools ?? []).flatMap((t) => (t.state === 'approval-requested' && t.approval?.kind === 'agent' ? [t.approval.requestId] : [])),
  )
  if (!waiting.length) return messages
  const rows = await prismaClient.agentRequest.findMany({
    where: { userId, id: { in: waiting }, status: { not: 'PENDING' } },
    select: { id: true, status: true, error: true, note: true, result: true },
  })
  if (!rows.length) return messages
  const byId = new Map(rows.map((r) => [r.id, r]))
  const settle = (t: ToolPart): ToolPart => {
    const row = t.approval?.kind === 'agent' && t.state === 'approval-requested' ? byId.get(t.approval.requestId) : undefined
    if (!row) return t
    if (row.status === 'APPLIED') return { ...t, state: 'output-available', decision: { approved: true }, output: row.result == null ? 'Done.' : clipOutput(row.result) }
    if (row.status === 'DENIED') return { ...t, state: 'output-denied', decision: { approved: false, reason: row.note ?? undefined } }
    if (row.status === 'FAILED') return { ...t, state: 'output-error', decision: { approved: true }, errorText: row.error ?? 'It failed.' }
    if (row.status === 'APPLYING') return { ...t, state: 'approval-responded', decision: { approved: true } }
    // Expired: nothing ran, and Allow can no longer run it.
    return { ...t, state: 'output-denied', decision: { approved: false, reason: 'Expired before it was allowed.' } }
  }
  return messages.map((m) => (m.tools?.length ? { ...m, tools: m.tools.map(settle) } : m))
}
