'use server'

import { revalidatePath } from 'next/cache'
import { onAuthenticateUser } from '@/actions/auth'
import { prismaClient } from '@/lib/prismaClient'
import { connectNumberWebhook, decryptedApiKey, saveWhatsAppConnection } from '@/lib/whatsapp/connection'
import { getPhoneNumber, KapsoError } from '@/lib/whatsapp/kapso'
import { whatsAppTemplatesFor } from '@/lib/whatsapp/templates'

type Result = { ok: true; message?: string } | { ok: false; error: string }

async function currentUserId() {
  const auth = await onAuthenticateUser()
  return auth.user?.id ?? null
}

function kapsoMessage(error: unknown): string {
  if (error instanceof KapsoError && (error.status === 401 || error.status === 403)) {
    return 'Kapso did not accept that API key. Copy it again from API keys in your Kapso project.'
  }
  if (error instanceof KapsoError && error.status === 404) return 'Kapso has no number with that Phone number ID.'
  return error instanceof Error ? error.message : 'Kapso did not answer. Try again.'
}

/** Saves the creator's Kapso key, number and webhook secret, after checking them with Kapso. */
export async function saveWhatsApp(input: {
  apiKey: string
  phoneNumberId: string
  webhookSecret: string
}): Promise<Result> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  const phoneNumberId = input.phoneNumberId.trim()
  if (!/^\d{6,32}$/.test(phoneNumberId)) return { ok: false, error: 'The Phone number ID is the long number from Kapso (digits only).' }
  const existing = await decryptedApiKey(userId)
  const apiKey = input.apiKey.trim() || existing?.apiKey || ''
  if (!apiKey) return { ok: false, error: 'Paste your Kapso API key.' }
  if (!existing && !input.webhookSecret.trim()) {
    return { ok: false, error: 'Paste the webhook secret key you set on the Kapso webhook.' }
  }

  let displayPhone: string | null = null
  try {
    const number = await getPhoneNumber(apiKey, phoneNumberId)
    displayPhone = number.display_phone_number ?? null
  } catch (error) {
    return { ok: false, error: kapsoMessage(error) }
  }

  await saveWhatsAppConnection({
    userId,
    apiKey: input.apiKey.trim() || undefined,
    phoneNumberId,
    webhookSecret: input.webhookSecret.trim() || undefined,
    displayPhone,
  })
  // The webhook on the number (messages in, and your replies from the phone) is set up here too.
  const hook = await connectNumberWebhook(userId)
  revalidatePath('/integrations/whatsapp')
  revalidatePath('/integrations')
  const connected = displayPhone ? `Connected ${displayPhone}` : 'WhatsApp connected'
  return hook.ok
    ? { ok: true, message: `${connected}. Messages come in.` }
    : { ok: true, message: `${connected}, but the Kapso webhook was not set: ${hook.error}` }
}

export async function testWhatsApp(): Promise<Result> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  const saved = await decryptedApiKey(userId)
  if (!saved) return { ok: false, error: 'Connect WhatsApp first.' }
  try {
    const number = await getPhoneNumber(saved.apiKey, saved.phoneNumberId)
    const hook = await connectNumberWebhook(userId)
    if (!hook.ok) return { ok: false, error: `Kapso answered, but the webhook could not be set: ${hook.error}` }
    return { ok: true, message: `Kapso answered for ${number.display_phone_number ?? saved.phoneNumberId}, and the webhook is on.` }
  } catch (error) {
    return { ok: false, error: kapsoMessage(error) }
  }
}

export async function disconnectWhatsApp(): Promise<Result> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  await prismaClient.whatsAppConnection.deleteMany({ where: { userId } })
  revalidatePath('/integrations/whatsapp')
  revalidatePath('/integrations')
  return { ok: true, message: 'WhatsApp disconnected' }
}

/**
 * The approved templates sent to project sign-ups: the greeting right after they sign up with
 * WhatsApp, and the reminder a day and an hour before. Each is "name|language", or empty for none.
 */
export async function saveWhatsAppProjectTemplates(input: { greeting: string; reminder: string }): Promise<Result> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  const picked = [input.greeting, input.reminder].map((value) => (typeof value === 'string' ? value.trim() : ''))
  if (picked.some(Boolean)) {
    let approved: string[]
    try {
      approved = (await whatsAppTemplatesFor(userId)).map((t) => `${t.name}|${t.language}`)
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Kapso did not answer. Try again.' }
    }
    if (picked.some((value) => value && !approved.includes(value))) {
      return { ok: false, error: 'That template is not approved (any more). Pick another.' }
    }
  }
  const updated = await prismaClient.whatsAppConnection.updateMany({
    where: { userId },
    data: { greetingTemplate: picked[0] || null, reminderTemplate: picked[1] || null },
  })
  if (!updated.count) return { ok: false, error: 'Connect WhatsApp first.' }
  revalidatePath('/integrations/whatsapp')
  return { ok: true, message: 'Project messages saved' }
}

/**
 * The STS button's AI switch for WhatsApp. `until` pauses until that time (at most 30 days on),
 * 'off' until turned on again, 'on' answers again.
 */
export async function setWhatsAppAi(input: { mode: 'on' | 'off' } | { mode: 'until'; until: string }): Promise<Result> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  let data: { aiReplies: boolean; aiPausedUntil: Date | null }
  if (input.mode === 'until') {
    const until = new Date(input.until)
    const now = Date.now()
    if (Number.isNaN(until.getTime()) || until.getTime() <= now || until.getTime() > now + 30 * 24 * 60 * 60 * 1000) {
      return { ok: false, error: 'Pick a time in the next 30 days.' }
    }
    data = { aiReplies: true, aiPausedUntil: until }
  } else if (input.mode === 'off') data = { aiReplies: false, aiPausedUntil: null }
  else if (input.mode === 'on') data = { aiReplies: true, aiPausedUntil: null }
  else return { ok: false, error: 'Unknown choice.' }
  const updated = await prismaClient.whatsAppConnection.updateMany({ where: { userId }, data })
  if (!updated.count) return { ok: false, error: 'Connect WhatsApp first.' }
  return { ok: true }
}
