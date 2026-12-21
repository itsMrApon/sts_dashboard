'use server'

import { onAuthenticateUser } from '@/actions/auth'
import { COMPOSE_KINDS, composeThreadDraft, type ComposeKind } from '@/lib/messages/compose'
import { deleteDraft } from '@/lib/messages/drafts'
import { decideToolPart } from '@/lib/messages/toolApprovals'
import { inboxDataFor, type InboxData, type PartnerAssistantInfo } from '@/lib/messages/inboxData'
import { whatsAppTemplatesFor } from '@/lib/whatsapp/templates'
import type { WhatsAppTemplate } from '@/lib/whatsapp/kapso'
import {
  createAssistantChat,
  deleteThread,
  saveAssistantTurn,
  loadThread,
  sendInboxReply,
  openThread,
  saveCustomerHabit,
  openPrivateChat,
  sendLeadWhatsAppTemplate,
  setThreadAiPaused,
  setThreadState,
  type ThreadDetail,
} from '@/lib/messages/inbox'

type Result<T> = { ok: true; data: T } | { ok: false; error: string }

async function currentUserId() {
  const auth = await onAuthenticateUser()
  return auth.user?.id ?? null
}

const message = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong. Try again.')

export async function loadThreadAction(input: { id: string }): Promise<Result<ThreadDetail>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  const thread = await openThread(userId, input?.id)
  return thread ? { ok: true, data: thread } : { ok: false, error: 'That conversation is gone.' }
}

export async function sendReplyAction(input: { id: string; text: string; subject?: string; via?: string }): Promise<Result<ThreadDetail>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  try {
    await sendInboxReply(userId, input.id, { text: input.text, subject: input.subject, via: typeof input.via === 'string' ? input.via : undefined })
  } catch (error) {
    return { ok: false, error: message(error) }
  }
  const thread = await loadThread(userId, input.id)
  return thread ? { ok: true, data: thread } : { ok: false, error: 'Sent, but the conversation could not be reloaded.' }
}

type PrivateTarget = { leadId?: string; threadId?: string }
const privateTarget = (input: PrivateTarget | null | undefined) =>
  typeof input?.leadId === 'string' && input.leadId ? { leadId: input.leadId } : typeof input?.threadId === 'string' && input.threadId ? { threadId: input.threadId } : null

/** Note habits: a rule about one customer (their lead, or their conversation), saved in their private chat. */
export async function saveHabitAction(input: PrivateTarget & { text: string }): Promise<Result<ThreadDetail>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  const target = privateTarget(input)
  if (!target || typeof input.text !== 'string') return { ok: false, error: 'Write the habit first.' }
  try {
    const chat = await saveCustomerHabit(userId, target, input.text)
    return chat ? { ok: true, data: chat } : { ok: false, error: 'Saved, but the chat could not be reloaded.' }
  } catch (error) {
    return { ok: false, error: message(error) }
  }
}

/** A customer's private chat, made if needed: where @sts answers about them are saved. */
export async function openPrivateChatAction(input: PrivateTarget): Promise<Result<ThreadDetail>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  const target = privateTarget(input)
  if (!target) return { ok: false, error: 'That conversation is gone.' }
  try {
    return { ok: true, data: await openPrivateChat(userId, target) }
  } catch (error) {
    return { ok: false, error: message(error) }
  }
}

export async function setAiPausedAction(input: { id: string; paused: boolean }): Promise<Result<null>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  try {
    await setThreadAiPaused(userId, input.id, input.paused)
  } catch (error) {
    return { ok: false, error: message(error) }
  }
  return { ok: true, data: null }
}

/** The approved WhatsApp templates the creator can start a chat with. */
export async function listWhatsAppTemplatesAction(): Promise<Result<WhatsAppTemplate[]>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  try {
    return { ok: true, data: await whatsAppTemplatesFor(userId) }
  } catch (error) {
    return { ok: false, error: message(error) }
  }
}

/** Starts a lead's WhatsApp chat with an approved template, then returns their thread. */
export async function sendWhatsAppTemplateAction(input: {
  id: string
  name: string
  language: string
  values: Record<string, string>
}): Promise<Result<ThreadDetail>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  if (typeof input?.id !== 'string' || typeof input.name !== 'string' || typeof input.language !== 'string') {
    return { ok: false, error: 'Pick a template.' }
  }
  const values: Record<string, string> = {}
  for (const [key, value] of Object.entries(input.values ?? {})) {
    if (typeof value === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(key)) values[key] = value
  }
  try {
    await sendLeadWhatsAppTemplate(userId, input.id, { name: input.name, language: input.language, values })
  } catch (error) {
    return { ok: false, error: message(error) }
  }
  const thread = await loadThread(userId, input.id)
  return thread ? { ok: true, data: thread } : { ok: false, error: 'Sent, but the conversation could not be reloaded.' }
}

/** "Write with AI" in a conversation: the draft is saved there; nothing is sent. */
export async function composeDraftAction(input: { id: string; kind: string; note?: string; via?: string }): Promise<Result<ThreadDetail>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  if (!(COMPOSE_KINDS as readonly string[]).includes(input.kind)) return { ok: false, error: 'Pick what to write.' }
  try {
    const thread = await composeThreadDraft(
      userId,
      input.id,
      input.kind as ComposeKind,
      input.note?.trim().slice(0, 500),
      typeof input.via === 'string' ? input.via : undefined,
    )
    if (!thread) return { ok: false, error: 'That conversation is gone.' }
    return { ok: true, data: thread }
  } catch (error) {
    return { ok: false, error: message(error) }
  }
}

export async function discardDraftAction(input: { id: string }): Promise<Result<null>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  const thread = await loadThread(userId, input.id)
  if (thread?.conversationId) await deleteDraft(userId, thread.conversationId)
  return { ok: true, data: null }
}

export type { InboxData, PartnerAssistantInfo }

export async function listInboxAction(): Promise<Result<InboxData>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  return { ok: true, data: await inboxDataFor(userId) }
}

/** Starts a new partner chat in Messages and returns its id. */
export async function createAssistantChatAction(): Promise<Result<{ threadId: string }>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  try {
    return { ok: true, data: await createAssistantChat(userId) }
  } catch (error) {
    return { ok: false, error: message(error) }
  }
}

/** Saves a partner chat turn (the ask and the assistant's answer) and returns the thread. */
export async function saveAssistantTurnAction(input: { id: string; ask?: string; reply: string }): Promise<Result<ThreadDetail>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  try {
    await saveAssistantTurn(userId, input.id, { ask: input.ask, reply: input.reply })
  } catch (error) {
    return { ok: false, error: message(error) }
  }
  const thread = await loadThread(userId, input.id)
  return thread ? { ok: true, data: thread } : { ok: false, error: 'Saved, but the conversation could not be reloaded.' }
}

/**
 * Allow (once or always) or Deny a tool card in one of your AI chats. Sends the chat back with the
 * card's result.
 */
export async function decideToolCallAction(input: {
  threadId: string
  toolId: string
  approve: boolean
  scope?: 'once' | 'always'
  reason?: string
}): Promise<Result<ThreadDetail>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  if (typeof input?.threadId !== 'string' || typeof input.toolId !== 'string' || typeof input.approve !== 'boolean') {
    return { ok: false, error: 'That request is gone.' }
  }
  if (input.reason !== undefined && typeof input.reason !== 'string') return { ok: false, error: 'Say why in words.' }
  try {
    const decided = await decideToolPart(userId, {
      threadId: input.threadId,
      toolId: input.toolId.slice(0, 64),
      approve: input.approve,
      scope: input.scope === 'always' ? 'always' : 'once',
      reason: input.reason,
    })
    const thread = await loadThread(userId, input.threadId)
    if (!decided.ok) return thread ? { ok: false, error: decided.error } : { ok: false, error: decided.error }
    return thread ? { ok: true, data: thread } : { ok: false, error: 'Done, but the conversation could not be reloaded.' }
  } catch (error) {
    return { ok: false, error: message(error) }
  }
}

/** Pin, archive (or unarchive) a conversation, or rename one of your own AI chats. */
export async function setThreadStateAction(input: {
  id: string
  pinned?: boolean
  archived?: boolean
  title?: string | null
}): Promise<Result<null>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  if (typeof input.id !== 'string' || !input.id || input.id.length > 160) return { ok: false, error: 'That conversation is gone.' }
  if (input.title !== undefined && input.title !== null && typeof input.title !== 'string') return { ok: false, error: 'Give the chat a name.' }
  try {
    await setThreadState(userId, input.id, {
      pinned: typeof input.pinned === 'boolean' ? input.pinned : undefined,
      archived: typeof input.archived === 'boolean' ? input.archived : undefined,
      title: input.title,
    })
    return { ok: true, data: null }
  } catch (error) {
    return { ok: false, error: message(error) }
  }
}

/** Deletes a conversation's history from STS for good (nothing is unsent). */
export async function deleteThreadAction(input: { id: string }): Promise<Result<null>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  if (typeof input.id !== 'string' || !input.id || input.id.length > 160) return { ok: false, error: 'That conversation is gone.' }
  try {
    await deleteThread(userId, input.id)
    return { ok: true, data: null }
  } catch (error) {
    return { ok: false, error: message(error) }
  }
}
