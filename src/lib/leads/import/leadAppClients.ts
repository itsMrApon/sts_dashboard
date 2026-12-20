import 'server-only'
import { decryptToken, encryptToken } from '@/lib/messages/encrypt'
import { prismaClient } from '@/lib/prismaClient'
import { LEAD_APP_HEADERS, LEAD_APP_INFO, LEAD_APP_KINDS, isLeadAppKind, type LeadAppKind } from './leadAppInfo'
import { MAX_IMPORT_ROWS } from './leadImportApps'

/**
 * Reading contacts from the creator's own Twenty, listmonk and Mautic. The connection is a
 * WorkspacePartnerConnector row (kind twenty | listmonk | mautic, mcpUrl = the app's address); the
 * key or password is encrypted in configJson.secretEnc, never in authSecret, so it never reaches
 * the partner tool registry or a page.
 */

export type LeadAppCredentials = { apiKey?: string; username?: string; password?: string }
export type LeadAppConnection = { baseUrl: string; credentials: LeadAppCredentials }
export type LeadAppSheet = { headers: string[]; rows: string[][]; total: number | null; capped: boolean }

const REQUEST_TIMEOUT_MS = 15_000
/** All the pages of one import together: past this, what was read so far is imported and the rest is left. */
const IMPORT_DEADLINE_MS = 60_000

export class LeadAppError extends Error {}

/** "crm.example.com/" or "https://crm.example.com/rest" → "https://crm.example.com". Null when it isn't an address. */
export function normalizeLeadAppUrl(raw: string): string | null {
  const text = raw.trim()
  if (!text) return null
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.username || url.password) return null
  const path = url.pathname.replace(/\/+$/, '').replace(/\/(rest|api)$/i, '')
  return `${url.origin}${path}`
}

export function encryptCredentials(credentials: LeadAppCredentials): string {
  return encryptToken(JSON.stringify(credentials))
}

function parseCredentials(configJson: unknown): LeadAppCredentials | null {
  const enc = configJson && typeof configJson === 'object' ? (configJson as { secretEnc?: unknown }).secretEnc : null
  const plain = typeof enc === 'string' ? decryptToken(enc) : null
  if (!plain) return null
  try {
    const value = JSON.parse(plain) as LeadAppCredentials
    return value && typeof value === 'object' ? value : null
  } catch {
    return null
  }
}

export async function loadLeadAppConnection(userId: string, kind: LeadAppKind): Promise<LeadAppConnection | null> {
  const row = await prismaClient.workspacePartnerConnector.findFirst({
    where: { userId, kind, enabled: true },
    orderBy: { updatedAt: 'desc' },
    select: { mcpUrl: true, configJson: true },
  })
  const credentials = row ? parseCredentials(row.configJson) : null
  return row && credentials ? { baseUrl: row.mcpUrl, credentials } : null
}

function authHeader(kind: LeadAppKind, credentials: LeadAppCredentials): string {
  if (kind === 'twenty') return `Bearer ${credentials.apiKey ?? ''}`
  // listmonk (API user + token, or an admin login on older versions) and Mautic both take basic auth.
  return `Basic ${Buffer.from(`${credentials.username ?? ''}:${credentials.password ?? ''}`, 'utf8').toString('base64')}`
}

async function getJson(kind: LeadAppKind, connection: LeadAppConnection, path: string): Promise<unknown> {
  const label = LEAD_APP_INFO[kind].label
  let res: Response
  try {
    res = await fetch(`${connection.baseUrl}${path}`, {
      headers: { Accept: 'application/json', Authorization: authHeader(kind, connection.credentials) },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    })
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
    throw new LeadAppError(
      timedOut
        ? `${label} didn’t answer in time. Check that it’s running at ${connection.baseUrl}.`
        : `Couldn’t reach ${label} at ${connection.baseUrl}. Check the address and that sts-ai can reach it.`,
    )
  }
  if (res.status === 401 || res.status === 403) {
    throw new LeadAppError(`${label} said no to that ${kind === 'twenty' ? 'API key' : 'login'}. Check it in Integrations.`)
  }
  if (res.status === 404) throw new LeadAppError(`${connection.baseUrl} doesn’t look like ${label}. Check the address.`)
  if (!res.ok) throw new LeadAppError(`${label} answered with an error (${res.status}). Try again in a minute.`)
  try {
    return await res.json()
  } catch {
    throw new LeadAppError(`${connection.baseUrl} didn’t answer like ${label}. Check the address.`)
  }
}

/* ----------------------------- reading values ----------------------------- */

const obj = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
/** Text as stored: trimmed, never transliterated (Bangla names stay as written). */
const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '')
const join = (parts: unknown[], sep = ' ') => parts.map(str).filter(Boolean).join(sep)

type LeadAppRow = { name: string; position: string; email: string; phone: string; company: string; website: string; address: string; notes: string }
const toCells = (row: LeadAppRow): string[] => [row.name, row.position, row.email, row.phone, row.company, row.website, row.address, row.notes]

/* --------------------------------- Twenty --------------------------------- */

const TWENTY_PAGE = 60

function twentyRow(person: Record<string, unknown>): LeadAppRow {
  const name = obj(person.name)
  const emails = obj(person.emails)
  const phones = obj(person.phones)
  const company = obj(person.company)
  const domain = company.domainName
  const linkedin = obj(person.linkedinLink)
  return {
    name: join([name.firstName, name.lastName]),
    position: str(person.jobTitle),
    // Twenty ≥ 0.30 keeps emails and phones as objects; older versions as plain text.
    email: str(emails.primaryEmail) || str(person.email),
    phone: join([phones.primaryPhoneCallingCode ?? phones.primaryPhoneCountryCode, phones.primaryPhoneNumber]) || str(person.phone),
    company: str(company.name),
    website: str(obj(domain).primaryLinkUrl) || str(domain),
    address: str(person.city),
    notes: str(linkedin.primaryLinkUrl) ? `LinkedIn: ${str(linkedin.primaryLinkUrl)}` : '',
  }
}

async function readTwenty(connection: LeadAppConnection, limit: number, deadline: number): Promise<LeadAppSheet> {
  const rows: string[][] = []
  let cursor: string | null = null
  let total: number | null = null
  let capped = false
  for (;;) {
    const query = new URLSearchParams({ limit: String(Math.min(TWENTY_PAGE, limit - rows.length)), depth: '1' })
    if (cursor) query.set('starting_after', cursor)
    const body = obj(await getJson('twenty', connection, `/rest/people?${query.toString()}`))
    const people = obj(body.data).people
    if (!Array.isArray(people)) throw new LeadAppError(`${connection.baseUrl} didn’t answer like Twenty. Check the address.`)
    if (typeof body.totalCount === 'number') total = body.totalCount
    for (const person of people) rows.push(toCells(twentyRow(obj(person))))
    const pageInfo = obj(body.pageInfo)
    cursor = str(pageInfo.endCursor) || null
    if (!pageInfo.hasNextPage || !cursor || people.length === 0) break
    if (rows.length >= limit || Date.now() > deadline) {
      capped = true
      break
    }
  }
  return { headers: [...LEAD_APP_HEADERS], rows, total, capped }
}

/* -------------------------------- listmonk -------------------------------- */

const LISTMONK_PAGE = 500

function listmonkRow(subscriber: Record<string, unknown>): LeadAppRow {
  const attribs = obj(subscriber.attribs)
  const lists = Array.isArray(subscriber.lists)
    ? subscriber.lists
        .map(obj)
        .filter((list) => str(list.subscription_status) !== 'unsubscribed')
        .map((list) => str(list.name))
        .filter(Boolean)
    : []
  return {
    name: str(subscriber.name),
    position: str(attribs.position) || str(attribs.title) || str(attribs.job_title),
    email: str(subscriber.email),
    phone: str(attribs.phone) || str(attribs.mobile),
    company: str(attribs.company),
    website: str(attribs.website),
    address: str(attribs.city) || str(attribs.address),
    notes: lists.length ? `listmonk lists: ${lists.join(', ')}` : '',
  }
}

async function readListmonk(connection: LeadAppConnection, limit: number, deadline: number): Promise<LeadAppSheet> {
  const rows: string[][] = []
  let total: number | null = null
  let capped = false
  for (let page = 1; ; page++) {
    const query = new URLSearchParams({ page: String(page), per_page: String(Math.min(LISTMONK_PAGE, limit)), order_by: 'id', order: 'asc' })
    const data = obj(obj(await getJson('listmonk', connection, `/api/subscribers?${query.toString()}`)).data)
    const results = data.results
    if (!Array.isArray(results)) throw new LeadAppError(`${connection.baseUrl} didn’t answer like listmonk. Check the address.`)
    if (typeof data.total === 'number') total = data.total
    for (const raw of results) {
      const subscriber = obj(raw)
      // Someone who blocklisted you never comes back as a lead.
      if (str(subscriber.status) === 'blocklisted') continue
      rows.push(toCells(listmonkRow(subscriber)))
    }
    const seen = page * Number(data.per_page || LISTMONK_PAGE)
    if (results.length === 0 || (total !== null && seen >= total)) break
    if (rows.length >= limit || Date.now() > deadline) {
      capped = true
      break
    }
  }
  return { headers: [...LEAD_APP_HEADERS], rows: rows.slice(0, limit), total, capped: capped || rows.length > limit }
}

/* --------------------------------- Mautic --------------------------------- */

const MAUTIC_PAGE = 200

function mauticRow(contact: Record<string, unknown>): LeadAppRow {
  const fields = obj(obj(contact.fields).all)
  const tags = Array.isArray(contact.tags) ? contact.tags.map((tag) => str(obj(tag).tag)).filter(Boolean) : []
  const points = Number(contact.points ?? fields.points)
  const notes = [points > 0 ? `Mautic points: ${points}` : '', tags.length ? `Tags: ${tags.join(', ')}` : ''].filter(Boolean).join(' · ')
  return {
    name: join([fields.firstname, fields.lastname]),
    position: str(fields.position),
    email: str(fields.email),
    phone: str(fields.mobile) || str(fields.phone),
    company: str(fields.company),
    website: str(fields.website),
    address: join([fields.address1, fields.address2, fields.city, fields.state, fields.zipcode, fields.country], ', '),
    notes,
  }
}

async function readMautic(connection: LeadAppConnection, limit: number, deadline: number): Promise<LeadAppSheet> {
  const rows: string[][] = []
  let total: number | null = null
  let capped = false
  for (let start = 0; ; start += MAUTIC_PAGE) {
    const query = new URLSearchParams({
      start: String(start),
      limit: String(Math.min(MAUTIC_PAGE, limit)),
      search: '!is:anonymous',
      orderBy: 'id',
      orderByDir: 'asc',
    })
    const body = obj(await getJson('mautic', connection, `/api/contacts?${query.toString()}`))
    if (!('contacts' in body)) throw new LeadAppError(`${connection.baseUrl} didn’t answer like Mautic. Check the address and that its API is on.`)
    // Mautic sends an object keyed by id, or [] when there are none.
    const contacts = Array.isArray(body.contacts) ? body.contacts : Object.values(obj(body.contacts))
    const reported = Number(body.total)
    if (Number.isFinite(reported)) total = reported
    for (const contact of contacts) rows.push(toCells(mauticRow(obj(contact))))
    if (contacts.length < MAUTIC_PAGE || (total !== null && start + contacts.length >= total)) break
    if (rows.length >= limit || Date.now() > deadline) {
      capped = true
      break
    }
  }
  return { headers: [...LEAD_APP_HEADERS], rows: rows.slice(0, limit), total, capped: capped || rows.length > limit }
}

/* ---------------------------------- entry ---------------------------------- */

/** Every contact the app has, up to MAX_IMPORT_ROWS, as a sheet the mapping dialog can show. */
export async function readLeadAppContacts(kind: LeadAppKind, connection: LeadAppConnection, limit = MAX_IMPORT_ROWS): Promise<LeadAppSheet> {
  const deadline = Date.now() + IMPORT_DEADLINE_MS
  if (kind === 'twenty') return readTwenty(connection, limit, deadline)
  if (kind === 'listmonk') return readListmonk(connection, limit, deadline)
  return readMautic(connection, limit, deadline)
}

/** One small read, to check the address and login before they are saved. Returns how many contacts it has, when the app says. */
export async function testLeadAppConnection(kind: LeadAppKind, connection: LeadAppConnection): Promise<number | null> {
  const sheet = await readLeadAppContacts(kind, connection, 1)
  return sheet.total
}

/** The address of each app the creator connected, or null. For Integrations and Lead → Import. */
export async function loadLeadAppUrls(userId: string): Promise<Record<LeadAppKind, string | null>> {
  const rows = await prismaClient.workspacePartnerConnector.findMany({
    where: { userId, kind: { in: [...LEAD_APP_KINDS] }, enabled: true },
    orderBy: { updatedAt: 'desc' },
    select: { kind: true, mcpUrl: true, configJson: true },
  })
  const urls: Record<LeadAppKind, string | null> = { twenty: null, listmonk: null, mautic: null }
  for (const row of rows) {
    if (!isLeadAppKind(row.kind) || urls[row.kind]) continue
    // Only a row with saved credentials counts: one without can't import anything.
    const enc = row.configJson && typeof row.configJson === 'object' ? (row.configJson as { secretEnc?: unknown }).secretEnc : null
    if (typeof enc === 'string' && enc) urls[row.kind] = row.mcpUrl
  }
  return urls
}
