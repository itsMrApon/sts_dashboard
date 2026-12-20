import nodemailer from 'nodemailer'
import { prismaClient } from '@/lib/prismaClient'
import { decryptToken } from '@/lib/messages/encrypt'

/**
 * All outgoing email: form answers, callback requests, review requests, webinar reminders and
 * Messages. Each creator's mail goes out through their own account (Integrations → Email); without
 * one, the platform's account is used. Works in the app and in the jobs worker.
 *
 * Resend goes over its HTTPS API, not SMTP: many servers block outgoing SMTP ports, and the API
 * needs no extra package. That covers the platform account (RESEND_API_KEY + RESEND_FROM) and a
 * creator who picked Resend in Integrations (host smtp.resend.com, the API key as password).
 * Everything else uses SMTP (nodemailer).
 */

const SMTP_TIMEOUT_MS = 15_000
const RESEND_API = 'https://api.resend.com/emails'
const RESEND_SMTP_HOST = 'smtp.resend.com'

export type SmtpSettings = {
  host: string
  port: number
  secure: boolean
  user: string
  pass: string
  fromEmail: string
  fromName: string | null
}

export type EmailSource = 'creator' | 'platform' | 'none'

/**
 * The platform's account: Resend's API when RESEND_API_KEY is set (from RESEND_FROM, else
 * SMTP_FROM), otherwise the SMTP_* account.
 */
function platformSmtp(): SmtpSettings | null {
  const resendKey = process.env.RESEND_API_KEY?.trim()
  const resendFrom = (process.env.RESEND_FROM || process.env.SMTP_FROM || '').trim()
  if (resendKey && resendFrom) {
    const parsed = parseFrom(resendFrom)
    return { host: RESEND_SMTP_HOST, port: 465, secure: true, user: 'resend', pass: resendKey, fromEmail: parsed.email, fromName: parsed.name }
  }
  const host = process.env.SMTP_HOST
  const user = process.env.SMTP_USER
  const pass = process.env.SMTP_PASS
  const fromEmail = process.env.SMTP_FROM || user
  const port = Number(process.env.SMTP_PORT || 587)
  if (!host || !user || !pass || !fromEmail || Number.isNaN(port)) return null
  return { host, port, user, pass, fromEmail, fromName: null, secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' }
}

async function creatorSmtp(userId: string): Promise<SmtpSettings | null> {
  const row = await prismaClient.emailConnection.findUnique({ where: { userId } })
  const pass = row ? decryptToken(row.passwordEnc) : null
  if (!row || !pass) return null
  return { host: row.host, port: row.port, secure: row.secure, user: row.username, pass, fromEmail: row.fromEmail, fromName: row.fromName }
}

async function resolveSmtp(userId: string | null | undefined): Promise<{ settings: SmtpSettings; source: Exclude<EmailSource, 'none'> } | null> {
  const own = userId ? await creatorSmtp(userId) : null
  if (own) return { settings: own, source: 'creator' }
  const platform = platformSmtp()
  return platform ? { settings: platform, source: 'platform' } : null
}

/** Which account this creator's email goes out through. */
export async function emailSourceFor(userId: string | null | undefined): Promise<EmailSource> {
  return (await resolveSmtp(userId))?.source ?? 'none'
}

export async function canSendEmail(userId: string | null | undefined): Promise<boolean> {
  return (await emailSourceFor(userId)) !== 'none'
}

/** Addresses we made up for WhatsApp-only buyers and imports are never real inboxes. */
export function isDeliverableEmail(email: string | null | undefined): email is string {
  return Boolean(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !/\.(invalid|local)$/i.test(email))
}

/** "Name <a@b.com>" or "a@b.com" → its parts (RESEND_FROM may be either). */
function parseFrom(value: string): { email: string; name: string | null } {
  const match = value.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/)
  return match ? { email: match[2].trim(), name: match[1].trim() || null } : { email: value.trim(), name: null }
}

const usesResendApi = (smtp: SmtpSettings) => smtp.host.trim().toLowerCase() === RESEND_SMTP_HOST

/** A display name in a From header: quoted, so commas, dots and Bangla names stay one name. */
function fromHeader(name: string | null | undefined, email: string) {
  const clean = (name ?? '').replace(/["\\\r\n]/g, '').trim()
  return clean ? `"${clean}" <${email}>` : email
}

class ResendError extends Error {}

/** One request to Resend's API, with a timeout; throws Resend's own reason when it refuses. */
async function resendRequest(apiKey: string, body: Record<string, unknown>) {
  let res: Response
  try {
    res = await fetch(RESEND_API, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(SMTP_TIMEOUT_MS),
    })
  } catch (error) {
    throw new ResendError(`Could not reach Resend: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (res.ok) return res
  const data = (await res.json().catch(() => null)) as { message?: string; name?: string } | null
  const error = new ResendError(`Resend refused it (${res.status}): ${data?.message || res.statusText}`)
  Object.assign(error, { status: res.status, resendName: data?.name })
  throw error
}

/**
 * Checks a Resend API key without sending anything: an empty email is refused as invalid (422)
 * when the key is good, and as unauthorised (401/403) when it is not.
 */
async function verifyResendKey(apiKey: string) {
  try {
    await resendRequest(apiKey, {})
  } catch (error) {
    const status = (error as { status?: number }).status
    if (status === 422 || status === 400) return
    if (status === 401 || status === 403) throw new Error('Resend did not accept that API key. Make a new one at resend.com/api-keys (Sending access is enough).')
    throw error
  }
}

function transportFor(smtp: SmtpSettings) {
  return nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: { user: smtp.user, pass: smtp.pass },
    connectionTimeout: SMTP_TIMEOUT_MS,
    greetingTimeout: SMTP_TIMEOUT_MS,
    socketTimeout: SMTP_TIMEOUT_MS,
  })
}

/** Logs in to the SMTP server without sending anything. Throws the server's reason on failure. */
export async function verifySmtp(smtp: SmtpSettings): Promise<void> {
  if (usesResendApi(smtp)) return verifyResendKey(smtp.pass)
  const transport = transportFor(smtp)
  try {
    await transport.verify()
  } finally {
    transport.close()
  }
}

/**
 * Sends one plain-text email for this creator. Returns false when no SMTP account is set up or
 * the address is not a real inbox; throws when the server refuses the message.
 */
export async function sendPlainEmail(input: {
  /** The creator the email is from; picks their own SMTP account. */
  userId: string | null | undefined
  to: string
  subject: string
  text: string
  replyTo?: string | null
  /** Shown as the sender's name when the creator's account has none (e.g. the business name). */
  fromName?: string | null
  /** The Message-ID this email answers, so mail apps thread it under the person's email. */
  inReplyTo?: string | null
}): Promise<boolean> {
  const inReplyTo = input.inReplyTo && /^<[^<>\s]{3,300}>$/.test(input.inReplyTo.trim()) ? input.inReplyTo.trim() : null
  if (!isDeliverableEmail(input.to)) return false
  const resolved = await resolveSmtp(input.userId)
  if (!resolved) return false
  const { settings, source } = resolved
  if (usesResendApi(settings)) {
    try {
      await resendRequest(settings.pass, {
        from: fromHeader(settings.fromName || input.fromName, settings.fromEmail),
        to: [input.to],
        subject: input.subject,
        text: input.text,
        ...(input.replyTo ? { reply_to: input.replyTo } : {}),
        ...(inReplyTo ? { headers: { 'In-Reply-To': inReplyTo, References: inReplyTo } } : {}),
      })
      return true
    } catch (error) {
      await rememberFailure(source, input.userId, error)
      throw error
    }
  }
  const transport = transportFor(settings)
  try {
    // An object (not a "Name <a@b>" string) so Bangla business names are encoded correctly.
    await transport.sendMail({
      from: { name: settings.fromName || input.fromName || '', address: settings.fromEmail },
      to: input.to,
      subject: input.subject,
      text: input.text,
      replyTo: input.replyTo || undefined,
      ...(inReplyTo ? { inReplyTo, references: inReplyTo } : {}),
    })
    return true
  } catch (error) {
    await rememberFailure(source, input.userId, error)
    throw error
  } finally {
    transport.close()
  }
}

/** A creator's own account that fails keeps the reason, so Integrations → Email can show it. */
async function rememberFailure(source: EmailSource, userId: string | null | undefined, error: unknown) {
  if (source !== 'creator' || !userId) return
  const reason = (error instanceof Error ? error.message : String(error)).slice(0, 500)
  await prismaClient.emailConnection.update({ where: { userId }, data: { lastError: reason } }).catch(() => undefined)
}
