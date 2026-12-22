import { homeDb } from '@/lib/prismaClient'
import { decryptToken, encryptToken } from '@/lib/messages/encrypt'

/**
 * Inngest runs sts-ai's background jobs (the sts-jobs-worker container). This reads whether its
 * keys are set and when the worker last answered a ping. Read by the web app and the worker.
 */

const INNGEST_PING_KEY = 'jobs.inngest.lastPing'

/** Platform-wide, so always the US database: the worker writes it and any creator's page reads it. */
async function readSetting(key: string): Promise<string | null> {
  const row = await homeDb.platformSetting.findUnique({ where: { key } })
  return row ? decryptToken(row.valueEnc) : null
}

async function writeSetting(key: string, value: string, userId: string | null) {
  const valueEnc = encryptToken(value)
  await homeDb.platformSetting.upsert({
    where: { key },
    create: { key, valueEnc, updatedByUserId: userId },
    update: { valueEnc, updatedByUserId: userId },
  })
}

/** The Inngest worker answers a ping by writing the time, so the owner can see it is connected. */
export async function recordInngestPing(): Promise<string> {
  const at = new Date().toISOString()
  await writeSetting(INNGEST_PING_KEY, at, null)
  return at
}

export type InngestStatus = {
  /** The app can send events (INNGEST_EVENT_KEY, or the local dev server). */
  canSend: boolean
  /** The worker can connect (INNGEST_SIGNING_KEY, or the local dev server). */
  workerKeySet: boolean
  dev: boolean
  /** When the worker last answered a ping. */
  lastPingAt: string | null
}

export async function loadInngestStatus(): Promise<InngestStatus> {
  const dev = process.env.INNGEST_DEV === '1'
  return {
    canSend: dev || Boolean(process.env.INNGEST_EVENT_KEY?.trim()),
    workerKeySet: dev || Boolean(process.env.INNGEST_SIGNING_KEY?.trim()),
    dev,
    lastPingAt: await readSetting(INNGEST_PING_KEY).catch(() => null),
  }
}

/** The app's public address, for links in emails and Telegram, as the jobs worker sees it. */
export function jobsAppUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL || '').replace(/\/+$/, '')
}
