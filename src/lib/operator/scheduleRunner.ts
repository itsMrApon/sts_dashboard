import 'server-only'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { appendToConversation, appendToConversationById, readStoredMessages } from '@/lib/messages/conversationStore'
import { prismaClient } from '@/lib/prismaClient'
import { linkedTelegram } from '@/lib/telegram/telegramAlerts'
import { sendTelegramMessage } from '@/lib/telegram/telegramApi'
import { runOperator } from './runOperator'

/**
 * Runs one scheduled /ai job (lib/operator/schedules.ts): /ai does the job with nobody watching,
 * the answer is posted in the job's Messages chat, and a short copy goes to Telegram when the
 * creator linked it. Writes go through the usual gate, so customer messages stay drafts.
 */

const TELEGRAM_CHARS = 3500
/** Earlier runs the job sees, so it can say what changed since last time. */
const HISTORY_TURNS = 4

export type ScheduleRunResult = { ok: true; threadId: string } | { ok: false; error: string }

function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/+$/, '')
}

/** The job's chat, made again if the creator deleted it. */
async function chatFor(userId: string, schedule: { id: string; title: string; threadId: string | null }): Promise<string | null> {
  if (schedule.threadId) {
    const found = await prismaClient.messageConversation.findFirst({
      where: { id: schedule.threadId, channel: { userId } },
      select: { id: true },
    })
    if (found) return found.id
  }
  const business = await getCreatorBusiness(userId)
  if (!business) return null
  const chat = await appendToConversation({ roomName: business.roomName, userId, externalId: `assistant:${crypto.randomUUID()}`, messages: [] })
  await prismaClient.messageConversation.update({ where: { id: chat.id }, data: { title: schedule.title } })
  await prismaClient.aiSchedule.update({ where: { id: schedule.id }, data: { threadId: chat.id } })
  return chat.id
}

/** `manual`: started with Run now in Messages, so it runs even while paused and keeps its next time. */
export async function runSchedule(scheduleId: string, opts: { userId?: string; manual?: boolean } = {}): Promise<ScheduleRunResult> {
  const schedule = await prismaClient.aiSchedule.findFirst({ where: { id: scheduleId, ...(opts.userId ? { userId: opts.userId } : {}) } })
  if (!schedule) return { ok: false, error: 'That scheduled job is gone.' }
  if (!schedule.enabled && !opts.manual) return { ok: false, error: 'Paused.' }

  const threadId = await chatFor(schedule.userId, schedule)
  if (!threadId) return { ok: false, error: 'Set up your business first.' }

  const conversation = await prismaClient.messageConversation.findUnique({ where: { id: threadId }, select: { messages: true } })
  const history = readStoredMessages(conversation?.messages)
    .filter((message) => message.role === 'user' || message.role === 'assistant')
    .slice(-HISTORY_TURNS)
    .map((message) => ({ role: message.role === 'user' ? ('user' as const) : ('assistant' as const), content: message.content }))

  const result = await runOperator({
    userId: schedule.userId,
    message: schedule.job,
    history,
    scheduled: { title: schedule.title, timezone: schedule.timezone },
  })
  const now = new Date()
  const reply = result.ok ? result.reply : `I couldn’t run “${schedule.title}”: ${result.error}`

  // The chat shows the answer with its tool cards (approvals included) and any UI it drew.
  await appendToConversationById(threadId, [
    result.ok
      ? {
          role: 'assistant',
          content: result.text,
          timestamp: now.toISOString(),
          ...(result.tools.length ? { tools: result.tools } : {}),
          ...(result.ui.length ? { ui: result.ui } : {}),
        }
      : { role: 'assistant', content: reply, timestamp: now.toISOString() },
  ])
  // A new message brings an archived chat back to the list (see setThreadState).
  await prismaClient.messageConversation.update({ where: { id: threadId }, data: { archivedAt: null } })
  await prismaClient.aiSchedule.update({
    where: { id: schedule.id },
    data: { lastRunAt: now, runCount: { increment: 1 }, lastError: result.ok ? null : result.error.slice(0, 300) },
  })

  const telegram = await linkedTelegram(schedule.userId).catch(() => null)
  if (telegram) {
    const text = `⏰ ${schedule.title}\n\n${reply}`
    await sendTelegramMessage(telegram.token, telegram.chatId, text.length > TELEGRAM_CHARS ? `${text.slice(0, TELEGRAM_CHARS)}…` : text, {
      buttonUrl: { label: 'Open sts-ai', url: `${appUrl()}/home` },
    }).catch(() => null)
  }

  return result.ok ? { ok: true, threadId } : { ok: false, error: result.error }
}
