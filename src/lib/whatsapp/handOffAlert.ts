import 'server-only'
import { linkedTelegram } from '@/lib/telegram/telegramAlerts'
import { sendTelegramMessage } from '@/lib/telegram/telegramApi'

/**
 * The AI handed a WhatsApp chat to the creator: tell their Telegram (when linked). The STS button
 * shows it too, read from the chat itself (creatorNotifications). Never throws: an alert that cannot
 * be sent must not break the customer's chat.
 */
export async function sendHandOffAlert(input: {
  userId: string
  conversationId: string
  who: string
  phone: string | null
  reason: string
  lastMessage: string
}) {
  try {
    const telegram = await linkedTelegram(input.userId)
    if (!telegram) return
    const base = (process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/$/, '')
    const chatUrl = `${base}/projects?inbox=${encodeURIComponent(input.conversationId)}`
    const text = [
      `🙋 WhatsApp · ${input.who} needs you`,
      `Why: ${input.reason}`,
      '',
      input.lastMessage.slice(0, 1500),
      '',
      'Reply from WhatsApp on your phone (or from Messages). The AI stays quiet in this chat until you tap Hand back to Chat AI in Messages.',
    ].join('\n')
    const result = await sendTelegramMessage(telegram.token, telegram.chatId, text, {
      // Telegram only accepts public https links on buttons.
      buttonUrl: chatUrl.startsWith('https://') ? { label: 'Open the chat', url: chatUrl } : undefined,
    })
    if (!result.ok) console.warn('[whatsapp-handoff-alert]', result.error)
  } catch (error) {
    console.warn('[whatsapp-handoff-alert]', error instanceof Error ? error.message : error)
  }
}
