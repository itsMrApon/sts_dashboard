import 'server-only'
import type { Prisma } from '@prisma/client'
import { prismaClient } from '@/lib/prismaClient'
import { encryptToken } from '@/lib/messages/encrypt'
import { jobsAppUrl } from '@/lib/jobs/inngestStatus'
import { createFathomWebhook, deleteFathomWebhook } from './client'

/** This server's own public address, when it is a real one (not a laptop or a tunnel). */
function liveBaseUrl(): string | null {
  if (process.env.NODE_ENV !== 'production') return null
  const base = jobsAppUrl()
  try {
    const url = new URL(base)
    if (url.protocol !== 'https:') return null
    if (/^(localhost|127\.|0\.0\.0\.0)|\.(ngrok-free\.(app|dev)|ngrok\.io|ngrok\.app|trycloudflare\.com|loca\.lt)$/i.test(url.hostname)) return null
    return base
  } catch {
    return null
  }
}

/**
 * Fathom sends each new call to the webhook saved when it was connected. Connected from a laptop,
 * that address is a dev tunnel (it was, in production), and calls stop arriving. Run by the daily
 * lead job on the live server: a webhook not pointing here is made again here, the old one removed.
 */
export async function ensureFathomWebhook(input: {
  userId: string
  apiKey: string
  metadata: Record<string, unknown> | null
}): Promise<'ok' | 'moved' | 'skipped'> {
  const base = liveBaseUrl()
  if (!base) return 'skipped'
  const destinationUrl = `${base}/api/webhooks/fathom?userId=${input.userId}`
  const current = typeof input.metadata?.destinationUrl === 'string' ? input.metadata.destinationUrl : null
  if (current === destinationUrl && input.metadata?.webhookId) return 'ok'

  const created = await createFathomWebhook(input.apiKey, destinationUrl, true)
  const oldId = typeof input.metadata?.webhookId === 'string' || typeof input.metadata?.webhookId === 'number' ? String(input.metadata.webhookId) : null
  if (oldId) await deleteFathomWebhook(input.apiKey, oldId).catch(() => undefined)
  await prismaClient.callIntelConnection.update({
    where: { userId_provider: { userId: input.userId, provider: 'FATHOM' } },
    data: {
      metadata: {
        webhookId: created.id ? String(created.id) : null,
        webhookSecret: created.secret ? encryptToken(String(created.secret)) : null,
        destinationUrl,
      } as Prisma.InputJsonValue,
    },
  })
  console.info('[fathom] webhook moved to this server', { userId: input.userId, from: current ? new URL(current).host : null })
  return 'moved'
}
