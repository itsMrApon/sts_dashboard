import 'server-only'
import { loadLeadAppConnection, LeadAppError, type LeadAppConnection } from '@/lib/leads/import/leadAppClients'

/**
 * Writing to the creator's own Mautic for follow-ups: put a lead in as a contact, add it to (or
 * take it out of) the follow-up campaign, and read back what happened (opens, clicks, unsubscribe).
 * Same connection as Lead → Import (address + API user, HTTP basic auth). No Next.js imports: the
 * follow-up job runs it.
 */

const REQUEST_TIMEOUT_MS = 15_000

export type MauticCampaign = { id: number; name: string; published: boolean }
export type MauticEvent = { kind: 'sent' | 'opened' | 'clicked'; at: Date; label: string }

export class MauticError extends LeadAppError {}

export async function loadMauticConnection(userId: string): Promise<LeadAppConnection | null> {
  return loadLeadAppConnection(userId, 'mautic')
}

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

/** Mautic sends lists as an object keyed by id, or [] when empty. */
function listOf(value: unknown): Record<string, unknown>[] {
  return (Array.isArray(value) ? value : Object.values(obj(value))).map(obj)
}

async function request(connection: LeadAppConnection, method: 'GET' | 'POST', path: string, body?: unknown): Promise<Record<string, unknown>> {
  const { username = '', password = '' } = connection.credentials
  let res: Response
  try {
    res = await fetch(`${connection.baseUrl}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        Authorization: `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    })
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
    throw new MauticError(timedOut ? `Mautic didn’t answer in time (${connection.baseUrl}).` : `Couldn’t reach Mautic at ${connection.baseUrl}.`)
  }
  if (res.status === 401 || res.status === 403) {
    throw new MauticError('Mautic said no to that login. Its user needs to edit contacts and campaigns (Lead → Import).')
  }
  if (res.status === 404) throw new MauticError(`Mautic couldn’t find that (${path.split('?')[0]}).`)
  if (!res.ok) throw new MauticError(`Mautic answered with an error (${res.status}).`)
  try {
    return obj(await res.json())
  } catch {
    throw new MauticError(`${connection.baseUrl} didn’t answer like Mautic.`)
  }
}

/** The creator's campaigns, for the follow-up picker. */
export async function listMauticCampaigns(connection: LeadAppConnection): Promise<MauticCampaign[]> {
  const body = await request(connection, 'GET', '/api/campaigns?limit=100&orderBy=name&minimal=true')
  if (!('campaigns' in body)) throw new MauticError(`${connection.baseUrl} didn’t answer like Mautic. Check that its API is on.`)
  return listOf(body.campaigns)
    .map((campaign) => ({
      id: Number(campaign.id),
      name: typeof campaign.name === 'string' && campaign.name.trim() ? campaign.name.trim() : `Campaign ${campaign.id}`,
      published: campaign.isPublished === true || campaign.isPublished === 1 || campaign.isPublished === '1',
    }))
    .filter((campaign) => Number.isInteger(campaign.id) && campaign.id > 0)
}

/** Create the contact, or update the one with this email (Mautic matches on email). Returns its id. */
export async function upsertMauticContact(
  connection: LeadAppConnection,
  lead: { name: string; email: string; company: string | null; phone: string | null; website: string | null },
): Promise<number> {
  // A person's name splits into first and last; a business keeps its whole name as the first name.
  const words = lead.name.trim().split(/\s+/)
  const isBusiness = Boolean(lead.company && lead.company.trim() === lead.name.trim())
  const body = await request(connection, 'POST', '/api/contacts/new', {
    email: lead.email,
    firstname: isBusiness ? lead.name.trim() : words[0] ?? '',
    lastname: isBusiness ? '' : words.slice(1).join(' '),
    company: lead.company ?? (isBusiness ? lead.name : ''),
    phone: lead.phone ?? '',
    website: lead.website ?? '',
    tags: ['sts-ai'],
    overwriteWithBlank: false,
  })
  const id = Number(obj(body.contact).id)
  if (!Number.isInteger(id) || id <= 0) throw new MauticError('Mautic didn’t return the contact.')
  return id
}

export async function addToMauticCampaign(connection: LeadAppConnection, campaignId: number, contactId: number): Promise<void> {
  const body = await request(connection, 'POST', `/api/campaigns/${campaignId}/contact/${contactId}/add`, {})
  if (body.success === false || body.success === 0) throw new MauticError('Mautic didn’t add the contact to the campaign.')
}

export async function removeFromMauticCampaign(connection: LeadAppConnection, campaignId: number, contactId: number): Promise<void> {
  try {
    await request(connection, 'POST', `/api/campaigns/${campaignId}/contact/${contactId}/remove`, {})
  } catch (err) {
    // Already gone (contact or campaign deleted in Mautic): nothing left to stop.
    if (err instanceof MauticError && /couldn’t find/.test(err.message)) return
    throw err
  }
}

/** Whether they unsubscribed from email (Mautic's "do not contact" on the email channel). */
export async function mauticEmailOptedOut(connection: LeadAppConnection, contactId: number): Promise<boolean> {
  const body = await request(connection, 'GET', `/api/contacts/${contactId}`)
  return listOf(obj(body.contact).doNotContact).some((entry) => entry.channel === 'email')
}

function eventTime(raw: unknown): Date | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null
  const date = new Date(typeof raw === 'string' && !/[zZ]|[+-]\d\d:?\d\d$/.test(raw) ? `${raw.replace(' ', 'T')}Z` : raw)
  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * Email events after `since`, oldest first: sent, opened, and clicked (a tracked link or a visit
 * to the creator's tracked pages counts as a click: they came to look).
 */
export async function readMauticEvents(connection: LeadAppConnection, contactId: number, since: Date | null): Promise<MauticEvent[]> {
  const query = new URLSearchParams({ limit: '50', 'order[0]': 'timestamp', 'order[1]': 'DESC' })
  for (const type of ['email.sent', 'email.read', 'page.hit']) query.append('filters[includeEvents][]', type)
  const body = await request(connection, 'GET', `/api/contacts/${contactId}/activity?${query.toString()}`)
  const events: MauticEvent[] = []
  for (const event of listOf(body.events)) {
    const at = eventTime(event.timestamp)
    if (!at || (since && at <= since)) continue
    const type = String(event.event ?? '')
    const kind = type === 'email.sent' ? 'sent' : type === 'email.read' ? 'opened' : type === 'page.hit' ? 'clicked' : null
    if (!kind) continue
    const label = typeof event.eventLabel === 'string' ? event.eventLabel : obj(event.eventLabel).label
    events.push({ kind, at, label: typeof label === 'string' ? label.slice(0, 160) : '' })
  }
  return events.sort((a, b) => a.at.getTime() - b.at.getTime())
}
