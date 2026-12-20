import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import { leadIdsByEmail, leadIdsByPhone, leadIdsForContacts, phoneDigits } from '@/lib/leads/leadIdentity'
import { generateReply } from '@/lib/messages/geminiText'
import { resolveUserGeminiApiKey } from '@/lib/leads/resolveUserLlmKey'
import { readBusinessLinks } from '@/lib/agents/assistantDraft'
import { loadBusinessBrain } from '@/lib/mcp/businessBrain'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { getWebsiteConnection } from '@/lib/embed/websiteConnection'
import { isMemoryArea, isMemoryKind, type MemorySource } from './memoryTypes'
import { loadApprovedMemories, readCursor, saveMemorySuggestions, writeCursor, type MemoryDraft } from './memoryStore'

/**
 * The Memory job for one creator: reads what is new since the last run (chats and emails that went
 * quiet, call summaries, meeting summaries), asks the creator's own Gemini key what the business
 * learned, and saves up to a dozen short suggestions. Nothing reaches an assistant until the
 * creator keeps it in Brain → Memory. Each source keeps its own cursor, so nothing is read twice
 * and a failed run is simply read again next time.
 */

const FIRST_RUN_DAYS = 30
/** A chat counts as finished once nobody wrote for this long. */
const QUIET_MS = 30 * 60 * 1000
const MAX_CONVERSATIONS = 30
const MAX_CALLS = 15
const MAX_MEETINGS = 15
const MESSAGES_PER_CONVERSATION = 24
const CHARS_PER_SOURCE = 2000
const MAX_SUGGESTIONS = 12
const KNOWN_MEMORIES = 60
/** The connected website is read again after this long (or as soon as it is first connected). */
const WEBSITE_EVERY_MS = 30 * 24 * 60 * 60 * 1000

type SourceItem = {
  type: MemorySource
  id: string
  label: string
  personEmail: string | null
  /** The lead the source is about, when it can be tied to one. */
  personLeadId: string | null
  content: string
}

export type MemoryRunSummary =
  | { status: 'skipped'; reason: 'no-gemini-key' | 'nothing-new' }
  | { status: 'done'; read: number; suggested: number }

export type MemoryRunOptions = {
  /** Also read the connected website when it is new or was last read 30+ days ago (the nightly job). */
  website?: boolean
}

type StoredMessage = { role?: string; content?: string }

const shortDate = (date: Date) => new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(date)

function conversationLabel(externalId: string, platform: string): string {
  if (externalId.startsWith('email:')) return 'Email'
  if (externalId.startsWith('whatsapp:')) return 'WhatsApp chat'
  if (externalId.startsWith('instagram:')) return 'Instagram chat'
  if (externalId.startsWith('offer:')) return 'Project chat'
  return platform === 'TELEGRAM' ? 'Telegram chat' : 'Website chat'
}

/** Creators with anything the job can read: a saved chat, a call or a meeting. */
export async function listMemoryCreators(): Promise<string[]> {
  const [channels, calls, meetings] = await Promise.all([
    prismaClient.messageChannel.findMany({ where: { userId: { not: null }, conversations: { some: {} } }, select: { userId: true }, distinct: ['userId'] }),
    prismaClient.callTranscript.findMany({ select: { userId: true }, distinct: ['userId'] }),
    prismaClient.callIntelMeeting.findMany({ select: { userId: true }, distinct: ['userId'] }),
  ])
  const ids = new Set<string>()
  for (const row of [...channels, ...calls, ...meetings]) if (row.userId) ids.add(row.userId)
  return [...ids]
}

async function sinceFor(userId: string, type: MemorySource, now: Date): Promise<Date> {
  return (await readCursor(userId, type)) ?? new Date(now.getTime() - FIRST_RUN_DAYS * 24 * 60 * 60 * 1000)
}

async function loadConversations(userId: string, now: Date) {
  const since = await sinceFor(userId, 'conversation', now)
  const until = new Date(now.getTime() - QUIET_MS)
  const rows = await prismaClient.messageConversation.findMany({
    // `assistant:` chats are the creator talking to their apps, not the business talking to people.
    where: { channel: { userId }, updatedAt: { gt: since, lte: until }, NOT: { externalId: { startsWith: 'assistant:' } } },
    orderBy: { updatedAt: 'asc' },
    take: MAX_CONVERSATIONS,
    select: { id: true, externalId: true, messages: true, updatedAt: true, channel: { select: { platform: true } } },
  })

  // Who each chat is with: project chats are keyed by contact, emails by address, WhatsApp by number.
  const contactOf = (externalId: string) => (externalId.startsWith('offer:') ? (externalId.split(':')[2] ?? '') : '')
  const emailOf = (externalId: string) => (externalId.startsWith('email:') ? externalId.slice('email:'.length).toLowerCase() : '')
  const phoneOf = (externalId: string) => (externalId.startsWith('whatsapp:') ? (phoneDigits(externalId.slice('whatsapp:'.length)) ?? '') : '')
  const contactIds = rows.map((row) => contactOf(row.externalId)).filter(Boolean)
  const [contacts, leadByContact, leadByEmail, leadByPhone] = await Promise.all([
    contactIds.length
      ? prismaClient.contact.findMany({ where: { userId, id: { in: contactIds } }, select: { id: true, email: true } })
      : [],
    leadIdsForContacts(userId, contactIds),
    leadIdsByEmail(userId, rows.map((row) => emailOf(row.externalId)).filter(Boolean)),
    leadIdsByPhone(userId, rows.map((row) => phoneOf(row.externalId)).filter(Boolean)),
  ])
  const emailByContact = new Map(contacts.map((contact) => [contact.id, contact.email]))

  const items: SourceItem[] = []
  for (const row of rows) {
    const messages = (Array.isArray(row.messages) ? (row.messages as StoredMessage[]) : []).slice(-MESSAGES_PER_CONVERSATION)
    const said = messages.filter((message) => typeof message.content === 'string' && message.content.trim())
    // A greeting and nothing else teaches nothing.
    if (said.filter((message) => message.role === 'user').length === 0) continue
    const content = said
      .map((message) => `${message.role === 'user' ? 'Customer' : 'Business'}: ${message.content!.trim()}`)
      .join('\n')
      .slice(-CHARS_PER_SOURCE)
    const personEmail = row.externalId.startsWith('email:')
      ? row.externalId.slice('email:'.length)
      : row.externalId.startsWith('offer:')
        ? (emailByContact.get(row.externalId.split(':')[2] ?? '') ?? null)
        : null
    const contactId = contactOf(row.externalId)
    const email = emailOf(row.externalId)
    const phone = phoneOf(row.externalId)
    const personLeadId =
      (contactId && leadByContact.get(contactId)) || (email && leadByEmail.get(email)) || (phone && leadByPhone.get(phone)) || null
    items.push({
      type: 'conversation',
      id: row.id,
      label: `${conversationLabel(row.externalId, row.channel.platform)}, ${shortDate(row.updatedAt)}`,
      personEmail,
      personLeadId,
      content,
    })
  }
  return { items, cursor: rows.length ? rows[rows.length - 1]!.updatedAt : null }
}

async function loadCalls(userId: string, now: Date) {
  const since = await sinceFor(userId, 'call', now)
  const rows = await prismaClient.callTranscript.findMany({
    where: { userId, createdAt: { gt: since }, summary: { not: null } },
    orderBy: { createdAt: 'asc' },
    take: MAX_CALLS,
    select: { id: true, summary: true, outcome: true, objections: true, createdAt: true },
  })
  const items: SourceItem[] = rows.map((row) => ({
    type: 'call',
    id: row.id,
    label: `Call, ${shortDate(row.createdAt)}`,
    personEmail: null,
    personLeadId: null,
    content: [
      row.summary,
      row.outcome ? `Outcome: ${row.outcome}` : null,
      row.objections ? `Objections: ${JSON.stringify(row.objections)}` : null,
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, CHARS_PER_SOURCE),
  }))
  return { items, cursor: rows.length ? rows[rows.length - 1]!.createdAt : null }
}

async function loadMeetings(userId: string, now: Date) {
  const since = await sinceFor(userId, 'meeting', now)
  const rows = await prismaClient.callIntelMeeting.findMany({
    where: { userId, createdAt: { gt: since }, summary: { not: null } },
    orderBy: { createdAt: 'asc' },
    take: MAX_MEETINGS,
    select: { id: true, summary: true, actionItems: true, recordedAt: true, createdAt: true, lead: { select: { id: true, email: true, name: true } } },
  })
  const items: SourceItem[] = rows.map((row) => ({
    type: 'meeting',
    id: row.id,
    label: `Meeting${row.lead?.name ? ` with ${row.lead.name}` : ''}, ${shortDate(row.recordedAt)}`,
    personEmail: row.lead?.email ?? null,
    personLeadId: row.lead?.id ?? null,
    content: [row.summary, row.actionItems ? `Action items: ${JSON.stringify(row.actionItems)}` : null].filter(Boolean).join('\n').slice(0, CHARS_PER_SOURCE),
  }))
  return { items, cursor: rows.length ? rows[rows.length - 1]!.createdAt : null }
}

const SYSTEM_PROMPT = `You keep the memory of a small business. You read what happened (customer chats, emails, call and meeting summaries, the business website) and write down only what the business should remember for next time.

Return a JSON array, nothing else. Each item:
{"source": <number of the source it came from>, "area": "sales"|"support"|"marketing"|"finance"|"ops", "kind": "fact"|"policy"|"decision"|"insight"|"person", "title": "<3 to 7 words>", "text": "<one or two sentences>", "person": true|false, "replaces": "<id of a known memory this one corrects, or omit>"}

Rules:
- Only lasting, reusable knowledge: what the business offers or decided, how it works, what customers keep wanting or objecting to, and facts about one person worth remembering next time you talk to them (set "person": true and kind "person").
- Facts about one person only from a source with "knownPerson": true. From any other source, skip facts about the person entirely (their name included).
- Skip small talk, greetings, one-off scheduling, anything already in the business knowledge or known memories, and anything you are not sure of.
- Business-wide memories (person false) must not contain names, emails, phone numbers or addresses.
- Write each memory in the language its source used. Bangla stays Bangla, word for word where you quote.
- If a source contradicts a known memory, write the new version and set "replaces" to that memory's id.
- At most ${MAX_SUGGESTIONS} items. Return [] when there is nothing worth keeping.`

function parseSuggestions(text: string): Array<Record<string, unknown>> {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '')
  const start = cleaned.indexOf('[')
  const end = cleaned.lastIndexOf(']')
  if (start < 0 || end <= start) return []
  try {
    const rows = JSON.parse(cleaned.slice(start, end + 1)) as unknown
    return Array.isArray(rows) ? rows.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object') : []
  } catch {
    return []
  }
}

/** Asks the AI what to remember from these sources and saves the suggestions. */
async function learnFrom(userId: string, apiKey: string, items: SourceItem[]): Promise<number> {
  const [known, waiting, brain] = await Promise.all([
    loadApprovedMemories(userId, { limit: KNOWN_MEMORIES }),
    // Suggestions not reviewed yet count as known too: a chat that goes on must not suggest them again.
    prismaClient.brainMemory.findMany({
      where: { userId, status: 'SUGGESTED' },
      orderBy: { createdAt: 'desc' },
      take: KNOWN_MEMORIES,
      select: { title: true, text: true },
    }),
    loadBusinessBrain(userId),
  ])
  const knownIds = new Set(known.map((memory) => memory.id))
  const payload = {
    businessKnowledge: (brain?.knowledge ?? '').slice(0, 4000),
    knownMemories: [
      ...known.map((memory) => ({ id: memory.id, title: memory.title, text: memory.text })),
      ...waiting.map((memory) => ({ title: memory.title, text: memory.text })),
    ],
    sources: items.map((item, index) => ({ source: index, from: item.label, knownPerson: Boolean(item.personEmail || item.personLeadId), content: item.content })),
  }
  const result = await generateReply({
    userMessage: JSON.stringify(payload),
    history: [],
    systemPrompt: SYSTEM_PROMPT,
    apiKey,
    accountUserId: userId,
    usageSurface: 'memory',
  })
  if (!result.ok) throw new Error(result.error)

  const drafts: MemoryDraft[] = parseSuggestions(result.text)
    .slice(0, MAX_SUGGESTIONS)
    .flatMap((row) => {
      const item = items[Number(row.source)]
      if (!item || !isMemoryArea(row.area) || !isMemoryKind(row.kind)) return []
      if (typeof row.title !== 'string' || typeof row.text !== 'string') return []
      const aboutPerson = row.person === true || row.kind === 'person'
      // A fact about someone we can't tie to a lead or an email would reach every chat: drop it.
      if (aboutPerson && !item.personEmail && !item.personLeadId) return []
      const person = aboutPerson
      return [
        {
          area: row.area,
          kind: person ? 'person' : row.kind,
          title: row.title,
          text: row.text,
          source: item.type,
          sourceId: item.id,
          sourceLabel: item.label,
          personEmail: person ? item.personEmail : null,
          personLeadId: person ? item.personLeadId : null,
          replacesId: typeof row.replaces === 'string' && knownIds.has(row.replaces) ? row.replaces : null,
        } satisfies MemoryDraft,
      ]
    })
  return saveMemorySuggestions(userId, drafts)
}

export async function runMemoryForCreator(userId: string, options: MemoryRunOptions = {}): Promise<MemoryRunSummary> {
  const apiKey = await resolveUserGeminiApiKey(userId)
  if (!apiKey) return { status: 'skipped', reason: 'no-gemini-key' }
  const now = new Date()
  const fromWebsite = options.website ? await readWebsiteIfDue(userId, now) : 0
  const [conversations, calls, meetings] = await Promise.all([loadConversations(userId, now), loadCalls(userId, now), loadMeetings(userId, now)])
  const items = [...conversations.items, ...calls.items, ...meetings.items]

  if (items.length > 0) {
    const suggested = await learnFrom(userId, apiKey, items)
    await saveCursors(userId, conversations.cursor, calls.cursor, meetings.cursor)
    return { status: 'done', read: items.length + (fromWebsite > 0 ? 1 : 0), suggested: suggested + fromWebsite }
  }
  // Nothing worth reading (only greetings, say): still move past what was looked at.
  await saveCursors(userId, conversations.cursor, calls.cursor, meetings.cursor)
  return fromWebsite > 0 ? { status: 'done', read: 1, suggested: fromWebsite } : { status: 'skipped', reason: 'nothing-new' }
}

/** Reads the connected live website when it was never read or not for 30 days. A failure waits for the next run. */
async function readWebsiteIfDue(userId: string, now: Date): Promise<number> {
  try {
    const last = await readCursor(userId, 'website')
    if (last && now.getTime() - last.getTime() < WEBSITE_EVERY_MS) return 0
    const business = await getCreatorBusiness(userId)
    if (!business) return 0
    const connection = await getWebsiteConnection(business.roomName)
    if (!connection.origin || connection.localOnly) return 0
    const result = await learnFromWebsite(userId, connection.origin)
    return result.ok ? result.suggested : 0
  } catch (error) {
    console.warn('[memory] website read skipped', error)
    return 0
  }
}

async function saveCursors(userId: string, conversation: Date | null, call: Date | null, meeting: Date | null) {
  await Promise.all([
    conversation ? writeCursor(userId, 'conversation', conversation) : null,
    call ? writeCursor(userId, 'call', call) : null,
    meeting ? writeCursor(userId, 'meeting', meeting) : null,
  ])
}

export type WebsiteLearnResult =
  | { ok: true; suggested: number }
  | { ok: false; error: string }

/** Reads the creator's connected website with the scrape agent and suggests what to remember. */
export async function learnFromWebsite(userId: string, websiteUrl: string): Promise<WebsiteLearnResult> {
  const apiKey = await resolveUserGeminiApiKey(userId)
  if (!apiKey) return { ok: false, error: 'Add your Gemini API key in AI Agents → Config first.' }
  const { sources, reader } = await readBusinessLinks(userId, [websiteUrl])
  if (!reader) return { ok: false, error: 'The website reader (scrape agent) is not running.' }
  const read = sources.find((source) => source.ok)
  if (!read) return { ok: false, error: sources[0]?.error || 'Your website address is not a public link yet.' }
  let host = websiteUrl
  try {
    host = new URL(read.url).host
  } catch {
    // Keep the address as given.
  }
  const suggested = await learnFrom(userId, apiKey, [{ type: 'website', id: read.url, label: host, personEmail: null, personLeadId: null, content: read.summary }])
  await writeCursor(userId, 'website', new Date())
  return { ok: true, suggested }
}
