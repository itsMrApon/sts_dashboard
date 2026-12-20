'use server'

import { revalidatePath, revalidateTag } from 'next/cache'
import { onAuthenticateUser } from '@/actions/auth'
import { prismaClient } from '@/lib/prismaClient'
import { FIND_BATCH_SIZE, FIND_PER_DAY, N8N_SCRIPT_ID, type AutomationRules } from '@/lib/leads/automation/rules'
import { loadAutomationRules, saveAutomationRules } from '@/lib/leads/automation/rulesStore'
import { searchTypes } from '@/lib/leads/searchTypes'

type Result = { ok: true; find: AutomationRules['find'] } | { ok: false; error: string }

export type DefaultSearchInput = {
  niche: string
  location: string
  on: boolean
  perDay: number
  batchSize: number
  n8nScriptId: string | null
}

/** Lead → Import → Default search: what to look for every morning, and how many before pausing. */
export async function saveDefaultSearchAction(input: DefaultSearchInput): Promise<Result> {
  const auth = await onAuthenticateUser()
  if (!auth.user) return { ok: false, error: 'Sign in again to save.' }
  const userId = auth.user.id

  const niche = searchTypes(typeof input?.niche === 'string' ? input.niche : '').join(', ')
  const location = typeof input?.location === 'string' ? input.location.trim() : ''
  if (!niche) return { ok: false, error: 'Say what kind of business to look for.' }
  if (!location) return { ok: false, error: 'Say where to look.' }
  if (niche.length > 255 || location.length > 255) return { ok: false, error: 'Keep it under 255 characters.' }
  const perDay = Number(input.perDay)
  const batchSize = Number(input.batchSize)
  if (!Number.isFinite(perDay) || perDay < FIND_PER_DAY.min || perDay > FIND_PER_DAY.max) {
    return { ok: false, error: `Per day is ${FIND_PER_DAY.min} to ${FIND_PER_DAY.max}.` }
  }
  if (!Number.isFinite(batchSize) || batchSize < FIND_BATCH_SIZE.min || batchSize > FIND_BATCH_SIZE.max) {
    return { ok: false, error: `A batch is ${FIND_BATCH_SIZE.min} to ${FIND_BATCH_SIZE.max} leads.` }
  }

  await prismaClient.callIntelSettings.upsert({
    where: { userId },
    create: { userId, businessNiche: niche, businessLocation: location },
    update: { businessNiche: niche, businessLocation: location },
  })
  const rules = await loadAutomationRules(userId)
  const saved = await saveAutomationRules(userId, {
    ...rules,
    find: { on: Boolean(input.on), perDay, batchSize, n8nScriptId: input.n8nScriptId ?? null },
  })
  revalidatePath('/lead', 'layout')
  revalidateTag('lead-dashboard')
  return { ok: true, find: saved.find }
}

/**
 * Lead → Import → n8n: run this workflow every morning into the Default search batch, or stop
 * (null). Only the workflow changes; the search itself is set on the Google Maps tile.
 */
export async function setDefaultSearchWorkflowAction(scriptId: string | null): Promise<Result> {
  const auth = await onAuthenticateUser()
  if (!auth.user) return { ok: false, error: 'Sign in again to save.' }
  const userId = auth.user.id
  if (scriptId !== null && (typeof scriptId !== 'string' || !N8N_SCRIPT_ID.test(scriptId))) {
    return { ok: false, error: 'That workflow can’t be run from here.' }
  }
  const rules = await loadAutomationRules(userId)
  const saved = await saveAutomationRules(userId, { ...rules, find: { ...rules.find, n8nScriptId: scriptId } })
  revalidatePath('/lead', 'layout')
  revalidateTag('lead-dashboard')
  return { ok: true, find: saved.find }
}
