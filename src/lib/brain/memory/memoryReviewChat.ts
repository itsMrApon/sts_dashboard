import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { resolveUserGeminiApiKey } from '@/lib/leads/resolveUserLlmKey'
import { appendToConversation, appendToConversationById, readStoredMessages } from '@/lib/messages/conversationStore'
import { generateReply, GEMINI_KEY_MISSING_MESSAGE } from '@/lib/messages/geminiText'
import { approveMemory, archiveMemory, listMemories } from './memoryStore'
import { MEMORY_AREA_LABEL, MEMORY_TEXT_MAX, MEMORY_TITLE_MAX, type MemoryView } from './memoryTypes'

/**
 * Brain → Memory as a chat in Messages ("What your AI learned"): it asks about one waiting memory
 * at a time, the creator answers (keep, drop, or the right version in their own words) and the
 * answer goes to the Brain. Keep and drop need no AI; a correction is read by the AI.
 */

export const MEMORY_REVIEW_KEY = 'assistant:memory-review'
const TITLE = 'What your AI learned'

const KEEP = /^\s*(keep|yes|y|ok|okay|right|correct|true|ঠিক|হ্যাঁ|রাখো|রাখ)\b/iu
const DROP = /^\s*(drop|no|n|wrong|delete|remove|false|ভুল|না|বাদ)\b/iu

/** A question about a memory, and the replies that settle one: what askNext looks back for. */
const ASKED = /^Your .+ assistant learned this/
const DECIDED = /^(Dropped\.|Kept[.,])/
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

function question(memory: MemoryView, left: number): string {
  const from = [memory.sourceLabel, day(memory.at)].filter(Boolean).join(', ')
  return [
    `Your ${MEMORY_AREA_LABEL[memory.area]} assistant learned this${from ? ` from ${from}` : ''}:`,
    '',
    `**${memory.title}**`,
    memory.text,
    memory.replacesTitle ? `\n(It would replace what it knows now: “${memory.replacesTitle}”.)` : null,
    '',
    `Keep it, drop it, or tell me the right version.${left > 1 ? ` ${left - 1} more after this.` : ''}`,
  ]
    .filter((line) => line !== null)
    .join('\n')
}

/** The chat (made the first time), with the next question in it if one is waiting and not asked yet. */
export async function openMemoryReview(userId: string): Promise<string> {
  const business = await getCreatorBusiness(userId)
  if (!business) throw new Error('Set up your business first.')
  const existing = await prismaClient.messageConversation.findFirst({
    where: { externalId: MEMORY_REVIEW_KEY, channel: { roomName: business.roomName } },
    select: { id: true, messages: true },
  })
  const conversation =
    existing ?? (await appendToConversation({ roomName: business.roomName, userId, externalId: MEMORY_REVIEW_KEY, messages: [] }))
  if (!existing) await prismaClient.messageConversation.update({ where: { id: conversation.id }, data: { title: TITLE } })
  await askNext(userId, conversation.id, existing ? readStoredMessages(existing.messages) : [])
  return conversation.id
}

/** Asks about the oldest waiting memory, unless that is already the last thing asked. */
async function askNext(userId: string, conversationId: string, stored?: ReturnType<typeof readStoredMessages>) {
  const { suggested } = await listMemories(userId)
  const next = suggested.at(-1)
  const messages =
    stored ??
    readStoredMessages((await prismaClient.messageConversation.findUnique({ where: { id: conversationId }, select: { messages: true } }))?.messages)
  const last = messages.at(-1)
  if (!next) {
    if (last && last.role === 'user') {
      await appendToConversationById(conversationId, [{ role: 'assistant', content: 'That was all of them. New ones show up here.', timestamp: new Date().toISOString() }])
    }
    return
  }
  // Already asked and not answered yet (a follow-up question in between still counts): don't ask again.
  const askedAt = messages.findLastIndex((message) => message.role === 'assistant' && ASKED.test(message.content))
  const decidedSince = messages.slice(askedAt + 1).some((message) => message.role === 'assistant' && DECIDED.test(message.content))
  if (askedAt >= 0 && !decidedSince && messages[askedAt].content.includes(`**${next.title}**`)) return
  await appendToConversationById(conversationId, [{ role: 'assistant', content: question(next, suggested.length), timestamp: new Date().toISOString() }])
}

/** The creator's answer to the memory being asked about: applied, then the next question. */
export async function answerMemoryReview(userId: string, conversationId: string, answer: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const { suggested } = await listMemories(userId)
  const memory = suggested.at(-1)
  const now = () => new Date().toISOString()
  const say = (content: string) => appendToConversationById(conversationId, [{ role: 'assistant', content, timestamp: now() }])
  await appendToConversationById(conversationId, [{ role: 'user', from: 'creator', content: answer.slice(0, 2000), timestamp: now() }])
  if (!memory) {
    await askNext(userId, conversationId)
    return { ok: true }
  }

  let decision: { action: 'keep' | 'drop' | 'edit' | 'unclear'; title?: string; text?: string; reply?: string }
  if (KEEP.test(answer) && answer.trim().split(/\s+/).length <= 3) decision = { action: 'keep' }
  else if (DROP.test(answer) && answer.trim().split(/\s+/).length <= 3) decision = { action: 'drop' }
  else {
    const apiKey = await resolveUserGeminiApiKey(userId)
    if (!apiKey) {
      await say(GEMINI_KEY_MISSING_MESSAGE)
      return { ok: true }
    }
    const result = await generateReply({
      userMessage: [
        `The memory: title “${memory.title}”, text “${memory.text}”.`,
        `Where it came from: your ${MEMORY_AREA_LABEL[memory.area]} assistant, ${[memory.sourceLabel, day(memory.at)].filter(Boolean).join(', ') || 'a customer chat'}${memory.personEmail ? `, about ${memory.personEmail}` : ''}.`,
        memory.replacesTitle ? `It would replace the kept memory “${memory.replacesTitle}”.` : '',
        `The owner answered: “${answer}”.`,
        'Reply with JSON only: {"action":"keep"|"drop"|"edit"|"unclear","title":"…","text":"…","reply":"…"}.',
        'edit = the owner gave a correction: title (max 80 chars) and text (one sentence) are the corrected memory, in the owner’s language and words.',
        'unclear = the owner asked something or you cannot tell. reply answers their question from the lines above only (what it says, where it came from, that assistants use kept memories in future chats), in one or two short sentences, then asks: keep, drop, or the right version? Otherwise reply is empty.',
        // Picked from the script they typed, not left to the model.
        /[\u0980-\u09FF]/.test(answer) ? 'Write reply in Bangla, kept exactly as Bangla.' : 'Write reply in English.',
      ]
        .filter(Boolean)
        .join('\n'),
      history: [],
      systemPrompt: 'You turn a business owner’s answer about one saved fact into a decision. Never invent facts. Keep Bangla as Bangla.',
      apiKey,
      accountUserId: userId,
      usageSurface: 'memory-review',
    })
    const parsed = (() => {
      if (!result.ok) return null
      try {
        return JSON.parse(result.text.replace(/^```(?:json)?\s*|\s*```$/g, '')) as typeof decision
      } catch {
        return null
      }
    })()
    decision = parsed && ['keep', 'drop', 'edit', 'unclear'].includes(parsed.action) ? parsed : { action: 'unclear', reply: 'Keep it, drop it, or tell me the right version?' }
  }

  if (decision.action === 'unclear') {
    await say(decision.reply?.trim() || 'Keep it, drop it, or tell me the right version?')
    return { ok: true }
  }
  if (decision.action === 'drop') {
    await archiveMemory(userId, memory.id)
    await say('Dropped. Your assistants won’t use it.')
  } else {
    const edit =
      decision.action === 'edit' && decision.text?.trim()
        ? { title: (decision.title?.trim() || memory.title).slice(0, MEMORY_TITLE_MAX), text: decision.text.trim().slice(0, MEMORY_TEXT_MAX) }
        : undefined
    const kept = await approveMemory(userId, memory.id, edit)
    if (!kept.ok) {
      await say(kept.error)
      return { ok: true }
    }
    await say(edit ? `Kept, as: **${edit.title}**. ${edit.text}` : 'Kept. Every assistant knows it now.')
  }
  await askNext(userId, conversationId)
  return { ok: true }
}
