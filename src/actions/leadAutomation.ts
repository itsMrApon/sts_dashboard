'use server'

import { revalidatePath, revalidateTag } from 'next/cache'
import { onAuthenticateUser } from '@/actions/auth'
import { type AutomationRules } from '@/lib/leads/automation/rules'
import { loadAutomationRules, saveAutomationRules } from '@/lib/leads/automation/rulesStore'
import type { SortSettings } from '@/lib/leads/approach'
import { listMauticCampaigns, loadMauticConnection, MauticError, type MauticCampaign } from '@/lib/leads/mautic/mauticClient'

/** Lead → Automation: save the rules, and list the creator's Mautic campaigns for the follow-up picker. */

async function userId(): Promise<string | null> {
  const auth = await onAuthenticateUser()
  return auth.user?.id ?? null
}

export async function saveAutomationRulesAction(
  rules: AutomationRules,
): Promise<{ ok: true; rules: AutomationRules } | { ok: false; error: string }> {
  const id = await userId()
  if (!id) return { ok: false, error: 'Sign in again to save.' }
  // Find (the Default search) is set on Lead → Import, so a stale copy from this page never overwrites it.
  const current = await loadAutomationRules(id)
  const saved = await saveAutomationRules(id, { ...rules, find: current.find })
  revalidatePath('/lead', 'layout')
  // The calendar's Sort reads these rules.
  revalidateTag('lead-dashboard')
  return { ok: true, rules: saved }
}

export async function listMauticCampaignsAction(): Promise<
  { ok: true; connected: false } | { ok: true; connected: true; campaigns: MauticCampaign[] } | { ok: false; error: string }
> {
  const id = await userId()
  if (!id) return { ok: false, error: 'Sign in again.' }
  const connection = await loadMauticConnection(id)
  if (!connection) return { ok: true, connected: false }
  try {
    return { ok: true, connected: true, campaigns: await listMauticCampaigns(connection) }
  } catch (err) {
    return { ok: false, error: err instanceof MauticError ? err.message : 'Couldn’t read your Mautic campaigns.' }
  }
}

/** The calendar's Sort settings, kept with the rest of the rules. */
export async function saveSortSettingsAction(sort: SortSettings): Promise<{ ok: true } | { ok: false; error: string }> {
  const id = await userId()
  if (!id) return { ok: false, error: 'Sign in again to save.' }
  const rules = await loadAutomationRules(id)
  await saveAutomationRules(id, { ...rules, sort })
  revalidateTag('lead-dashboard')
  return { ok: true }
}
