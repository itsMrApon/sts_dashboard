import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import { isDeliverableEmail } from '@/lib/email/sendEmail'
import { isMorningSummaryVia, type MorningSummaryVia } from '@/lib/jobs/morningSummaryVia'

/** Lead → Automation → Morning summary: where it goes now, and what each choice needs. */
export type MorningSummarySetting = {
  /** What happens now: the choice, or (not chosen) Telegram when linked, else nothing. */
  via: MorningSummaryVia
  telegramLinked: boolean
  /** Their account address, where the email goes. */
  email: string | null
}

export async function loadMorningSummarySetting(userId: string): Promise<MorningSummarySetting> {
  const [settings, telegram, user] = await Promise.all([
    prismaClient.callIntelSettings.findUnique({ where: { userId }, select: { morningSummary: true } }),
    prismaClient.telegramConnection.findFirst({ where: { userId, enabled: true, chatId: { not: null } }, select: { userId: true } }),
    prismaClient.user.findUnique({ where: { id: userId }, select: { email: true } }),
  ])
  const chosen = isMorningSummaryVia(settings?.morningSummary) ? settings.morningSummary : null
  return {
    via: chosen ?? (telegram ? 'telegram' : 'off'),
    telegramLinked: Boolean(telegram),
    email: user && isDeliverableEmail(user.email) ? user.email : null,
  }
}
