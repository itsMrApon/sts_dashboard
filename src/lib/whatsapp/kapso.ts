/**
 * The few Kapso calls sts-ai needs, over plain fetch. Kapso proxies Meta's WhatsApp Cloud API,
 * so requests and responses use Meta's shape; switching a creator to Meta direct later means
 * changing the base URL and the auth header only.
 */

const KAPSO_META_BASE = 'https://api.kapso.ai/meta/whatsapp/v24.0'
const TIMEOUT_MS = 15_000

export class KapsoError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'KapsoError'
  }
}

/** Kapso's own API (not the Meta proxy): the same project key works for both. */
const KAPSO_PLATFORM_BASE = 'https://api.kapso.ai/platform/v1'

async function kapsoFetch<T>(apiKey: string, path: string, init: RequestInit = {}, base = KAPSO_META_BASE): Promise<T> {
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: { 'X-API-Key': apiKey, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const body = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } | string }
  if (!res.ok) {
    const detail = typeof body.error === 'string' ? body.error : body.error?.message
    throw new KapsoError(detail || `Kapso answered ${res.status}`, res.status)
  }
  return body
}

/** The number's details, used to test a connection and show which number it is. */
export async function getPhoneNumber(apiKey: string, phoneNumberId: string) {
  return kapsoFetch<{ id?: string; display_phone_number?: string; verified_name?: string }>(
    apiKey,
    `/${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name`,
  )
}

/**
 * Sends a text reply. `to` is a phone number (digits) or, when WhatsApp hides it, the sender's
 * business-scoped user id. Only works inside the 24-hour window after the customer wrote.
 */
export async function sendText(input: {
  apiKey: string
  phoneNumberId: string
  to: { phone?: string | null; userId?: string | null }
  body: string
  replyTo?: string | null
}) {
  const recipient = input.to.phone ? { to: input.to.phone } : input.to.userId ? { recipient: input.to.userId } : null
  if (!recipient) throw new KapsoError('No recipient for the reply', 400)
  return kapsoFetch<{ messages?: { id: string }[] }>(input.apiKey, `/${encodeURIComponent(input.phoneNumberId)}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...recipient,
      type: 'text',
      // WhatsApp's limit is 4096 characters.
      text: { body: input.body.slice(0, 4000) },
      ...(input.replyTo ? { context: { message_id: input.replyTo } } : {}),
    }),
  })
}

/**
 * The WhatsApp Business Account a number belongs to: templates live on the account, not the number.
 * Kapso's Meta proxy does not return it for a number, so it comes from Kapso's Platform API.
 */
export async function getBusinessAccountId(apiKey: string, phoneNumberId: string): Promise<string | null> {
  const body = await kapsoFetch<{ data?: { business_account_id?: string | null } }>(
    apiKey,
    `/whatsapp/phone_numbers/${encodeURIComponent(phoneNumberId)}`,
    {},
    KAPSO_PLATFORM_BASE,
  )
  return body.data?.business_account_id ?? null
}

/**
 * The events sts-ai needs on the number: customers' messages, and messages sent from the number
 * (so a reply from the WhatsApp Business app on the creator's phone takes the chat over).
 */
export const WEBHOOK_EVENTS = ['whatsapp.message.received', 'whatsapp.message.sent'] as const

type NumberWebhook = { id: string; url?: string; kind?: string; events?: string[]; active?: boolean }

/**
 * Puts sts-ai's webhook on the number (Kapso's phone-number webhooks, not the project ones):
 * updates the one already pointing at `url` (events, secret, on), or creates it.
 */
export async function ensureNumberWebhook(input: { apiKey: string; phoneNumberId: string; url: string; secret: string }) {
  const base = `/whatsapp/phone_numbers/${encodeURIComponent(input.phoneNumberId)}/webhooks`
  const listed = await kapsoFetch<{ data?: NumberWebhook[] }>(input.apiKey, `${base}?kind=kapso&per_page=100`, {}, KAPSO_PLATFORM_BASE)
  const existing = (listed.data ?? []).find((hook) => hook.url === input.url)
  const body = { url: input.url, secret_key: input.secret, events: [...WEBHOOK_EVENTS], active: true }
  if (existing) {
    await kapsoFetch(input.apiKey, `${base}/${encodeURIComponent(existing.id)}`, { method: 'PATCH', body: JSON.stringify({ whatsapp_webhook: body }) }, KAPSO_PLATFORM_BASE)
    return 'updated' as const
  }
  await kapsoFetch(input.apiKey, base, { method: 'POST', body: JSON.stringify({ whatsapp_webhook: { kind: 'kapso', ...body } }) }, KAPSO_PLATFORM_BASE)
  return 'created' as const
}

/** An approved template sts-ai can send as it is: text only, with blanks to fill in the body. */
export type WhatsAppTemplate = {
  name: string
  language: string
  category: string
  /** NAMED templates take {{customer_name}}-style blanks; the rest are {{1}}, {{2}}… */
  named: boolean
  header: string | null
  body: string
  footer: string | null
  /** The body's blanks, in order: "1", "2"… or their names. */
  params: string[]
}

type MetaComponent = { type?: string; format?: string; text?: string; buttons?: { type?: string; url?: string }[] }
type MetaTemplate = { name?: string; language?: string; status?: string; category?: string; parameter_format?: string; components?: MetaComponent[] }

const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g

export function templateParams(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1]!))]
}

/** The text a template sends, with its blanks filled in (an empty blank stays as it was). */
export function fillTemplate(text: string, values: Record<string, string>): string {
  return text.replace(PLACEHOLDER, (whole, key: string) => values[key]?.trim() || whole)
}

/**
 * The account's approved templates that need nothing but body text: no media or blanks in the
 * header, no buttons that need values, no login codes.
 */
export async function listApprovedTemplates(apiKey: string, businessAccountId: string): Promise<WhatsAppTemplate[]> {
  const body = await kapsoFetch<{ data?: MetaTemplate[] }>(
    apiKey,
    `/${encodeURIComponent(businessAccountId)}/message_templates?status=APPROVED&limit=100`,
  )
  const usable: WhatsAppTemplate[] = []
  for (const t of body.data ?? []) {
    if (!t.name || !t.language || t.status !== 'APPROVED' || t.category === 'AUTHENTICATION') continue
    const parts = t.components ?? []
    const find = (type: string) => parts.find((c) => c.type?.toUpperCase() === type)
    const header = find('HEADER')
    const bodyPart = find('BODY')
    const buttons = find('BUTTONS')?.buttons ?? []
    if (!bodyPart?.text) continue
    if (header && (header.format?.toUpperCase() !== 'TEXT' || templateParams(header.text ?? '').length)) continue
    if (buttons.some((b) => !['QUICK_REPLY', 'URL', 'PHONE_NUMBER'].includes(b.type?.toUpperCase() ?? '') || (b.url && templateParams(b.url).length))) continue
    usable.push({
      name: t.name,
      language: t.language,
      category: t.category ?? '',
      named: t.parameter_format?.toUpperCase() === 'NAMED',
      header: header?.text ?? null,
      body: bodyPart.text,
      footer: find('FOOTER')?.text ?? null,
      params: templateParams(bodyPart.text),
    })
  }
  return usable
}

/** Sends an approved template: the only kind of message WhatsApp allows outside the 24-hour window. */
export async function sendTemplate(input: {
  apiKey: string
  phoneNumberId: string
  to: string
  template: WhatsAppTemplate
  values: Record<string, string>
}) {
  const { template } = input
  const parameters = template.params.map((key) => ({
    type: 'text',
    ...(template.named ? { parameter_name: key } : {}),
    text: (input.values[key] ?? '').trim().slice(0, 1000),
  }))
  return kapsoFetch<{ messages?: { id: string }[] }>(input.apiKey, `/${encodeURIComponent(input.phoneNumberId)}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: input.to,
      type: 'template',
      template: {
        name: template.name,
        language: { code: template.language },
        ...(parameters.length ? { components: [{ type: 'body', parameters }] } : {}),
      },
    }),
  })
}
