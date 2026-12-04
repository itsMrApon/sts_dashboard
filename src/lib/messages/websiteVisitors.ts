import 'server-only'
import { appendToConversation, type StoredCall } from '@/lib/messages/conversationStore'
import { findCallStart, WEBSITE_CALL_ROOM } from '@/lib/services/activity'

/**
 * Website visitors in Messages: their calls and forms join the same thread as their chat (one
 * person, one thread), keyed by the visitor id their chat is saved under. A visitor who never
 * chatted gets a thread of their own. Bangla and every other language stay exactly as spoken/typed.
 */

const LINE_MAX = 1000
const LINES_MAX = 200

function callLines(transcript: unknown): StoredCall['lines'] {
  return (Array.isArray(transcript) ? transcript : [])
    .filter(
      (line): line is { role: 'user' | 'agent'; text: string } =>
        !!line && typeof line === 'object' && ((line as { role?: unknown }).role === 'user' || (line as { role?: unknown }).role === 'agent') &&
        typeof (line as { text?: unknown }).text === 'string',
    )
    .slice(0, LINES_MAX)
    .map((line) => ({ role: line.role, text: line.text.slice(0, LINE_MAX) }))
}

function callHeadline(durationSec: number, summary: string | null): string {
  const minutes = Math.max(1, Math.round(durationSec / 60))
  const length = durationSec > 0 ? ` · ${minutes} min` : ''
  return summary?.trim() ? `Voice call${length}: ${summary.trim()}` : `Voice call${length}`
}

/**
 * Puts a finished website call into the caller's Messages thread. Only calls a visitor started on
 * your website count (we know who from the call's start); anything else is left
 * alone. Never throws.
 */
export async function attachWebsiteCall(call: {
  id: string
  userId: string
  roomName: string
  duration: number
  outcome: string | null
  summary: string | null
  transcript: unknown
  createdAt: Date
}): Promise<void> {
  try {
    const started = await findCallStart(call.roomName)
    if (!started) return
    await appendToConversation({
      roomName: call.roomName.replace(WEBSITE_CALL_ROOM, ''),
      userId: call.userId,
      externalId: started.visitorId || `call:${call.id}`,
      messages: [
        {
          role: 'user',
          content: callHeadline(call.duration, call.summary),
          timestamp: call.createdAt.toISOString(),
          call: { transcriptId: call.id, durationSec: call.duration || null, outcome: call.outcome, lines: callLines(call.transcript) },
        },
      ],
    })
  } catch (error) {
    console.error('[messages] could not add the website call', call.id, error)
  }
}

/**
 * Puts a sent form into the visitor's Messages thread, with every answer. The email to you still
 * goes out as before; this keeps the answers where you reply to people. Never throws.
 */
export async function attachWebsiteForm(input: {
  roomName: string
  userId: string
  visitorId: string | null
  submissionId: string | null
  formTitle: string
  answers: { label: string; value: string }[]
}): Promise<void> {
  try {
    const answered = input.answers.filter((answer) => answer.value.trim())
    if (!answered.length) return
    const externalId = input.visitorId || (input.submissionId ? `form:${input.submissionId}` : null)
    if (!externalId) return
    await appendToConversation({
      roomName: input.roomName,
      userId: input.userId,
      externalId,
      messages: [
        {
          role: 'user',
          subject: `Form: ${input.formTitle}`,
          content: answered.map((answer) => `${answer.label}: ${answer.value}`).join('\n'),
          timestamp: new Date().toISOString(),
          form: { submissionId: input.submissionId, answers: answered },
        },
      ],
    })
  } catch (error) {
    console.error('[messages] could not add the form', input.submissionId, error)
  }
}
