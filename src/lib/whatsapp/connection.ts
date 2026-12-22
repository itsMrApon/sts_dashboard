import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { prismaClient } from '@/lib/prismaClient'
import { enterRegionOf } from '@/lib/db/regionLookup'
import { decryptToken, encryptToken } from '@/lib/messages/encrypt'
import { publicBaseUrl } from '@/lib/offers/publicBaseUrl'
import { ensureNumberWebhook } from '@/lib/whatsapp/kapso'

/** Each creator's WhatsApp (Kapso) connection: saving, looking up by webhook token, verifying. */

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function webhookUrl(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/api/whatsapp/webhook/${token}`
}

/**
 * Where Kapso reaches this app. In development the public tunnel (NEXT_PUBLIC_APP_URL, https)
 * wins over the Wi-Fi address publicBaseUrl gives phones, which Kapso cannot reach.
 */
export function webhookBaseUrl(): string {
  const tunnel = process.env.NEXT_PUBLIC_APP_URL || ''
  if (process.env.NODE_ENV !== 'production' && tunnel.startsWith('https://')) return tunnel
  return publicBaseUrl() || tunnel
}

/** The STS button's AI switch for WhatsApp: off, paused until a time, or answering. */
export type WhatsAppAiState = { answering: boolean; pausedUntil: string | null }

export function whatsAppAiState(row: { aiReplies: boolean; aiPausedUntil: Date | null }, now = new Date()): WhatsAppAiState {
  if (!row.aiReplies) return { answering: false, pausedUntil: null }
  if (row.aiPausedUntil && row.aiPausedUntil > now) return { answering: false, pausedUntil: row.aiPausedUntil.toISOString() }
  return { answering: true, pausedUntil: null }
}

export type WhatsAppConnectionView = {
  connected: boolean
  phoneNumberId: string | null
  displayPhone: string | null
  webhookToken: string | null
  lastInboundAt: string | null
  /** "name|language" of the templates sent to project sign-ups. */
  greetingTemplate: string | null
  reminderTemplate: string | null
}

export async function loadWhatsAppConnectionView(userId: string): Promise<WhatsAppConnectionView> {
  const row = await prismaClient.whatsAppConnection.findUnique({ where: { userId } })
  if (!row) {
    return {
      connected: false,
      phoneNumberId: null,
      displayPhone: null,
      webhookToken: null,
      lastInboundAt: null,
      greetingTemplate: null,
      reminderTemplate: null,
    }
  }
  return {
    connected: true,
    phoneNumberId: row.phoneNumberId,
    displayPhone: row.displayPhone,
    webhookToken: decryptToken(row.webhookTokenEnc),
    lastInboundAt: row.lastInboundAt?.toISOString() ?? null,
    greetingTemplate: row.greetingTemplate,
    reminderTemplate: row.reminderTemplate,
  }
}

/** Saves or updates the connection. Blank secrets keep the saved ones; the webhook token stays. */
export async function saveWhatsAppConnection(input: {
  userId: string
  apiKey?: string
  phoneNumberId: string
  webhookSecret?: string
  displayPhone: string | null
}) {
  const existing = await prismaClient.whatsAppConnection.findUnique({ where: { userId: input.userId } })
  if (!existing) {
    if (!input.apiKey || !input.webhookSecret) throw new Error('API key and webhook secret are required')
    const token = randomBytes(24).toString('base64url')
    return prismaClient.whatsAppConnection.create({
      data: {
        userId: input.userId,
        apiKeyEnc: encryptToken(input.apiKey),
        phoneNumberId: input.phoneNumberId,
        webhookSecretEnc: encryptToken(input.webhookSecret),
        webhookTokenEnc: encryptToken(token),
        webhookTokenHash: hashToken(token),
        displayPhone: input.displayPhone,
      },
    })
  }
  return prismaClient.whatsAppConnection.update({
    where: { userId: input.userId },
    data: {
      phoneNumberId: input.phoneNumberId,
      displayPhone: input.displayPhone ?? existing.displayPhone,
      ...(input.apiKey ? { apiKeyEnc: encryptToken(input.apiKey) } : {}),
      ...(input.webhookSecret ? { webhookSecretEnc: encryptToken(input.webhookSecret) } : {}),
    },
  })
}

export type ResolvedConnection = {
  id: string
  userId: string
  apiKey: string
  phoneNumberId: string
  webhookSecret: string
  /** False while the AI is switched off or paused (the STS button). */
  aiAnswering: boolean
}

/** The connection a webhook URL token belongs to, with its secrets decrypted. */
export async function findConnectionByToken(token: string): Promise<ResolvedConnection | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null
  const webhookTokenHash = hashToken(token)
  await enterRegionOf('whatsAppTokenHash', webhookTokenHash)
  const row = await prismaClient.whatsAppConnection.findUnique({ where: { webhookTokenHash } })
  if (!row) return null
  const apiKey = decryptToken(row.apiKeyEnc)
  const webhookSecret = decryptToken(row.webhookSecretEnc)
  if (!apiKey || !webhookSecret) return null
  return {
    id: row.id,
    userId: row.userId,
    apiKey,
    phoneNumberId: row.phoneNumberId,
    webhookSecret,
    aiAnswering: whatsAppAiState(row).answering,
  }
}

export async function decryptedApiKey(userId: string) {
  const row = await prismaClient.whatsAppConnection.findUnique({ where: { userId } })
  if (!row) return null
  const apiKey = decryptToken(row.apiKeyEnc)
  return apiKey ? { apiKey, phoneNumberId: row.phoneNumberId } : null
}

/**
 * Puts this connection's webhook on the number in Kapso (both events), so nobody has to run a
 * command. Returns why it could not, in words, instead of throwing.
 */
export async function connectNumberWebhook(userId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const row = await prismaClient.whatsAppConnection.findUnique({ where: { userId } })
  if (!row) return { ok: false, error: 'Connect WhatsApp first.' }
  const apiKey = decryptToken(row.apiKeyEnc)
  const secret = decryptToken(row.webhookSecretEnc)
  const token = decryptToken(row.webhookTokenEnc)
  const base = webhookBaseUrl()
  if (!apiKey || !secret || !token) return { ok: false, error: 'The saved keys could not be read. Save them again.' }
  if (!base.startsWith('https://')) return { ok: false, error: `Kapso needs a public https address, and this app runs at ${base || 'no address'}.` }
  try {
    await ensureNumberWebhook({ apiKey, phoneNumberId: row.phoneNumberId, url: webhookUrl(base, token), secret })
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Kapso did not answer.' }
  }
}

/** Kapso signs the raw body: hex HMAC-SHA256 with the webhook's secret_key, no prefix. */
export function verifyKapsoSignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature) return false
  const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')
  const given = signature.trim().replace(/^sha256=/i, '')
  if (given.length !== expected.length) return false
  return timingSafeEqual(Buffer.from(given, 'utf8'), Buffer.from(expected, 'utf8'))
}

/** True the first time a delivery key is seen; false for a retry already handled. */
export async function claimDelivery(key: string, source: string): Promise<boolean> {
  try {
    await prismaClient.webhookDelivery.create({ data: { key: key.slice(0, 200), source } })
    return true
  } catch {
    return false
  }
}
