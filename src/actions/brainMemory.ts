'use server'

import { revalidatePath } from 'next/cache'
import { onAuthenticateUser } from '@/actions/auth'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { getWebsiteConnection } from '@/lib/embed/websiteConnection'
import { approveMemory, archiveMemory, saveMemorySuggestions } from '@/lib/brain/memory/memoryStore'
import { learnFromWebsite, runMemoryForCreator } from '@/lib/brain/memory/learnMemories'
import { MEMORY_TEXT_MAX, isMemoryArea } from '@/lib/brain/memory/memoryTypes'

type Result = { ok: true; message?: string } | { ok: false; error: string }

const SIGN_IN = 'Sign in again.'

async function currentUserId(): Promise<string | null> {
  const auth = await onAuthenticateUser()
  return auth.user?.id ?? null
}

function refresh() {
  revalidatePath('/ai-agents/brain', 'layout')
  revalidatePath('/ai-agents')
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

/** Keeps a suggested memory, with the creator's edits. From now on every assistant reads it. */
export async function keepMemory(input: { id: string; title?: string; text?: string; area?: string }): Promise<Result> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: SIGN_IN }
  if (typeof input?.id !== 'string') return { ok: false, error: 'Unknown memory.' }
  const result = await approveMemory(userId, input.id, {
    title: typeof input.title === 'string' ? input.title : undefined,
    text: typeof input.text === 'string' ? input.text : undefined,
    area: typeof input.area === 'string' ? input.area : undefined,
  })
  if (result.ok) refresh()
  return result
}

/** Discards a suggestion, or forgets a kept memory. It is never suggested again. */
export async function forgetMemory(input: { id: string }): Promise<Result> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: SIGN_IN }
  if (typeof input?.id !== 'string' || !(await archiveMemory(userId, input.id))) return { ok: false, error: 'That memory is gone. Refresh the page.' }
  refresh()
  return { ok: true }
}

/** A memory the creator writes: kept at once. Bangla is kept exactly as typed. */
export async function addMemory(input: { text: string; area: string }): Promise<Result> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: SIGN_IN }
  const text = typeof input?.text === 'string' ? input.text.replace(/\s+/g, ' ').trim().slice(0, MEMORY_TEXT_MAX) : ''
  if (text.length < 3) return { ok: false, error: 'Write what your AI should remember.' }
  if (!isMemoryArea(input.area)) return { ok: false, error: 'Pick an area.' }
  // The first few words make the title; the creator can edit it later.
  const words = text.split(' ')
  const title = words.slice(0, 7).join(' ') + (words.length > 7 ? '…' : '')
  const saved = await saveMemorySuggestions(userId, [{ area: input.area, kind: 'fact', title, text, source: 'manual', sourceLabel: 'You' }], 'APPROVED')
  if (saved === 0) return { ok: false, error: 'Your Brain already has this memory.' }
  refresh()
  return { ok: true }
}

/** Reads new chats, calls and meetings now instead of waiting for tonight's run. */
export async function learnMemoriesNow(): Promise<Result> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: SIGN_IN }
  try {
    const summary = await runMemoryForCreator(userId)
    refresh()
    if (summary.status === 'skipped') {
      return summary.reason === 'no-gemini-key'
        ? { ok: false, error: 'Add your Gemini API key in AI Agents → Config first.' }
        : { ok: true, message: 'Nothing new to learn from since the last run.' }
    }
    return {
      ok: true,
      message: summary.suggested > 0 ? `${plural(summary.suggested, 'new memory')} to review.` : `Read ${plural(summary.read, 'source')}; nothing new worth keeping.`,
    }
  } catch (error) {
    console.error('[memory] learn now failed', error)
    return { ok: false, error: 'Could not learn right now. Try again in a minute.' }
  }
}

/** Reads the creator's connected website and suggests what to remember from it. */
export async function learnFromMyWebsite(): Promise<Result> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: SIGN_IN }
  const business = await getCreatorBusiness(userId)
  if (!business) return { ok: false, error: 'Finish setting up your business first.' }
  const connection = await getWebsiteConnection(business.roomName)
  if (!connection.origin || connection.localOnly) return { ok: false, error: 'Connect your live website in Services → Connection first.' }
  try {
    const result = await learnFromWebsite(userId, connection.origin)
    if (!result.ok) return result
    refresh()
    return { ok: true, message: result.suggested > 0 ? `${plural(result.suggested, 'new memory')} from your website to review.` : 'Your website has nothing new for the Brain.' }
  } catch (error) {
    console.error('[memory] website read failed', error)
    return { ok: false, error: 'Could not read your website right now. Try again in a minute.' }
  }
}
