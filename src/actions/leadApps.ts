'use server'

import { revalidatePath, revalidateTag } from 'next/cache'
import { onAuthenticateUser } from '@/actions/auth'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { checkRateLimit } from '@/lib/embed/rateLimit'
import { prismaClient } from '@/lib/prismaClient'
import {
  LeadAppError,
  encryptCredentials,
  loadLeadAppConnection,
  normalizeLeadAppUrl,
  readLeadAppContacts,
  testLeadAppConnection,
  type LeadAppCredentials,
  type LeadAppSheet,
} from '@/lib/leads/import/leadAppClients'
import { LEAD_APP_INFO, isLeadAppKind, type LeadAppKind } from '@/lib/leads/import/leadAppInfo'

type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string }

const MAX_SECRET_LENGTH = 2000

async function requireUserId() {
  const auth = await onAuthenticateUser()
  return auth.user?.id ?? null
}

function revalidateLeadApps() {
  revalidatePath('/integrations')
  revalidatePath('/lead/import')
  revalidatePath('/lead/automation')
  revalidateTag('partner-connectors')
}

/**
 * Integrations → Twenty / listmonk / Mautic: check the address and login with one small read, then
 * save them. Blank secret fields keep what is saved, so changing the address alone works.
 */
export async function saveLeadAppConnection(input: {
  kind: string
  url: string
  apiKey?: string
  username?: string
  password?: string
}): Promise<ActionResult<{ total: number | null }>> {
  const userId = await requireUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  if (!isLeadAppKind(input.kind)) return { ok: false, error: 'Unknown app.' }
  const kind = input.kind
  const info = LEAD_APP_INFO[kind]

  const limit = await checkRateLimit(`lead-app-connect:${userId}`, 10, 60_000)
  if (!limit.ok) return { ok: false, error: 'Too many tries. Wait a minute.' }

  const baseUrl = normalizeLeadAppUrl(typeof input.url === 'string' ? input.url : '')
  if (!baseUrl) return { ok: false, error: `Paste the address you open ${info.label} at, like ${info.urlPlaceholder}.` }

  const business = await getCreatorBusiness(userId)
  if (!business) return { ok: false, error: 'Set up your business first.' }

  const typed: LeadAppCredentials = {}
  for (const field of info.fields) {
    const value = input[field.name]
    if (typeof value === 'string' && value.trim()) {
      if (value.length > MAX_SECRET_LENGTH) return { ok: false, error: `${field.label} is too long.` }
      typed[field.name] = value.trim()
    }
  }
  const saved = await loadLeadAppConnection(userId, kind)
  const credentials: LeadAppCredentials = { ...(saved?.credentials ?? {}), ...typed }
  const missing = info.fields.find((field) => !credentials[field.name])
  if (missing) return { ok: false, error: `Paste the ${missing.label.toLowerCase()} first.` }

  let total: number | null
  try {
    total = await testLeadAppConnection(kind, { baseUrl, credentials })
  } catch (err) {
    if (err instanceof LeadAppError) return { ok: false, error: err.message }
    console.error(`[lead-app ${kind}] test`, err)
    return { ok: false, error: `Couldn’t check ${info.label}. Try again.` }
  }

  const configJson = { secretEnc: encryptCredentials(credentials) }
  const existing = await prismaClient.workspacePartnerConnector.findFirst({
    where: { workspaceId: business.workspaceId, userId, kind },
    select: { id: true },
  })
  if (existing) {
    await prismaClient.workspacePartnerConnector.update({
      where: { id: existing.id },
      data: { mcpUrl: baseUrl, configJson, authType: 'lead-app', authSecret: null, enabled: true },
    })
  } else {
    await prismaClient.workspacePartnerConnector.create({
      data: {
        workspaceId: business.workspaceId,
        userId,
        kind,
        label: info.label,
        mcpUrl: baseUrl,
        authType: 'lead-app',
        authSecret: null,
        configJson,
        enabled: true,
      },
    })
  }
  revalidateLeadApps()
  return { ok: true, data: { total } }
}

export async function disconnectLeadApp(kind: string): Promise<ActionResult> {
  const userId = await requireUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  if (!isLeadAppKind(kind)) return { ok: false, error: 'Unknown app.' }
  await prismaClient.workspacePartnerConnector.deleteMany({ where: { userId, kind } })
  revalidateLeadApps()
  return { ok: true, data: undefined }
}

/**
 * Lead → Import: read every contact from the connected app. Nothing is saved here: the rows go to the
 * mapping dialog, and the import route saves them once the creator confirms.
 */
export async function readLeadAppForImport(kind: string): Promise<ActionResult<LeadAppSheet & { label: string }>> {
  const userId = await requireUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  if (!isLeadAppKind(kind)) return { ok: false, error: 'Unknown app.' }
  const appKind: LeadAppKind = kind
  const info = LEAD_APP_INFO[appKind]

  const limit = await checkRateLimit(`lead-app-read:${userId}`, 6, 60_000)
  if (!limit.ok) return { ok: false, error: 'Too many imports. Wait a minute.' }

  const connection = await loadLeadAppConnection(userId, appKind)
  if (!connection) return { ok: false, error: `Connect ${info.label} in Integrations first.` }

  try {
    const sheet = await readLeadAppContacts(appKind, connection)
    return { ok: true, data: { ...sheet, label: `${info.label} contacts` } }
  } catch (err) {
    if (err instanceof LeadAppError) return { ok: false, error: err.message }
    console.error(`[lead-app ${appKind}] read`, err)
    return { ok: false, error: `Couldn’t read ${info.label}. Try again.` }
  }
}
