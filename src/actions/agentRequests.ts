'use server'

import { revalidatePath } from 'next/cache'
import { onAuthenticateUser } from '@/actions/auth'
import { prismaClient } from '@/lib/prismaClient'
import { applyRequest, denyRequests, grantTools, revokeToolGrant } from '@/lib/agentBridge/bridge'
import { AgentInputError } from '@/lib/agentBridge/types'
import { EDITABLE_EMAIL_TOOLS } from '@/lib/agentBridge/actionLabels'
import { findLeadMatches } from '@/lib/leads/leadMatches'

type Outcome = { id: string; title: string; status: 'APPLIED' | 'FAILED' | 'SKIPPED'; error?: string }
type Result<T> = { ok: true; data: T } | { ok: false; error: string }

const MAX_BATCH = 50

async function currentUserId() {
  const auth = await onAuthenticateUser()
  return auth.user?.id ?? null
}

function cleanIds(ids: string[]): string[] {
  return [...new Set(ids.filter((id) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)))].slice(0, MAX_BATCH)
}

/** Writes the creator's subject/body edits into a still-pending email request (payload and preview). */
async function applyEmailEdits(userId: string, edits: { id: string; subject?: string; body?: string }): Promise<Result<null>> {
  if (!cleanIds([edits.id]).length) return { ok: false, error: 'That request was not found.' }
  const body = edits.body?.trim()
  const subject = edits.subject?.trim()
  if (edits.body !== undefined && !body) return { ok: false, error: 'The email is empty.' }
  const row = await prismaClient.agentRequest.findFirst({
    where: { id: edits.id, userId, status: 'PENDING' },
    select: { tool: true, input: true },
  })
  if (!row) return { ok: false, error: 'That request was already handled.' }
  if (!EDITABLE_EMAIL_TOOLS.has(row.tool)) return { ok: false, error: 'This request can’t be edited.' }
  const stored = (row.input ?? {}) as { display?: Record<string, unknown>; payload?: Record<string, unknown> }
  // Text stays exactly as written (Bangla included); only the length is capped like the agent's input.
  const next = {
    ...stored,
    display: { ...stored.display, ...(subject ? { subject: subject.slice(0, 200) } : {}), ...(body ? { message: body.slice(0, 10_000) } : {}) },
    payload: { ...stored.payload, ...(subject ? { subject: subject.slice(0, 200) } : {}), ...(body ? { body: body.slice(0, 10_000) } : {}) },
  }
  await prismaClient.agentRequest.update({ where: { id: edits.id }, data: { input: next } })
  return { ok: true, data: null }
}

/** Allows requests (once, or always for their tools) and applies them one by one. */
export async function approveAgentRequests(input: {
  ids: string[]
  scope: 'once' | 'always'
  /** The creator's edits to a drafted email (lead matches only), applied before the request runs. */
  edits?: { id: string; subject?: string; body?: string }
}): Promise<Result<Outcome[]>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  const ids = cleanIds(input.ids)
  if (input.edits) {
    if (!ids.includes(input.edits.id)) return { ok: false, error: 'Edits must belong to a request being approved.' }
    const edited = await applyEmailEdits(userId, input.edits)
    if (!edited.ok) return edited
  }
  const rows = await prismaClient.agentRequest.findMany({ where: { id: { in: ids }, userId }, select: { id: true, tool: true, title: true, detail: true } })
  if (input.scope === 'always') await grantTools(userId, rows.map((r) => r.tool))

  const outcomes: Outcome[] = []
  for (const row of rows) {
    const label = row.detail ? `${row.title} ${row.detail}` : row.title
    try {
      const outcome = await applyRequest(userId, row.id)
      outcomes.push({ id: row.id, title: label, status: outcome.status === 'APPLIED' ? 'APPLIED' : 'FAILED', error: outcome.error })
    } catch (error) {
      outcomes.push({ id: row.id, title: label, status: 'SKIPPED', error: error instanceof AgentInputError ? error.message : 'Could not apply.' })
    }
  }
  revalidatePath('/lead/automation')
  return { ok: true, data: outcomes }
}

/** Denies requests; the note goes back to the agent ("do this instead…"). */
export async function denyAgentRequests(input: { ids: string[]; note?: string }): Promise<Result<number>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  const count = await denyRequests(userId, cleanIds(input.ids), input.note?.trim() || null)
  revalidatePath('/lead/automation')
  return { ok: true, data: count }
}

/** Stops auto-allowing a tool: its next requests wait for approval again. */
export async function revokeAgentToolGrant(input: { id: string }): Promise<Result<null>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  await revokeToolGrant(userId, input.id)
  return { ok: true, data: null }
}

/** Lead → Automation "Find matches": the AI looks for leads that need what you sell. */
export async function findLeadMatchesAction(): Promise<Result<{ looked: number; matched: number }>> {
  const userId = await currentUserId()
  if (!userId) return { ok: false, error: 'Sign in again.' }
  try {
    const data = await findLeadMatches(userId)
    revalidatePath('/lead/automation')
    return { ok: true, data }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Could not look for matches. Try again.' }
  }
}
