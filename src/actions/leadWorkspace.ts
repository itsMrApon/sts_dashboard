'use server'

import { onAuthenticateUser } from '@/actions/auth'
import { getCallIntelLeadDetail } from '@/actions/callIntel'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { DEFAULT_CALL_GUIDE, type CallGuideSettings } from '@/lib/leads/callGuide/guide'
import { loadCallGuide } from '@/lib/leads/callGuide/loadCallGuide'
import { pickNextLead, type NextLead } from '@/lib/leads/nextLead'
import { loadLeadProjectPanel } from '@/lib/leads/projectLink/leadProjectLink'
import type { LeadProjectPanel } from '@/lib/leads/projectLink/linkTypes'
import type { LeadProfileData } from '@/app/(protectedRoutes)/lead/_components/leadProfileTypes'

/**
 * A lead in Messages: the panel above their AI chat (Approve to approach, Call guide, Send a
 * project) and "Call next lead".
 */

type Result<T> = { ok: true; data: T } | { ok: false; error: string }

export type LeadPanelData = {
  lead: LeadProfileData
  businessName: string
  hasGeminiKey: boolean
  projectPanel: LeadProjectPanel | null
  callGuide: CallGuideSettings
}

const UUID = /^[0-9a-f-]{36}$/i

export async function getLeadPanelAction(input: { leadId: string }): Promise<Result<LeadPanelData>> {
  const auth = await onAuthenticateUser()
  if (!auth.user) return { ok: false, error: 'Sign in again.' }
  const userId = auth.user.id
  if (typeof input?.leadId !== 'string' || !UUID.test(input.leadId)) return { ok: false, error: 'That lead is gone.' }
  const [detail, business, projectPanel, callGuide] = await Promise.all([
    getCallIntelLeadDetail(input.leadId),
    getCreatorBusiness(userId),
    loadLeadProjectPanel(userId, input.leadId).catch(() => null),
    loadCallGuide(userId).catch(() => DEFAULT_CALL_GUIDE),
  ])
  if (!detail || 'unavailable' in detail) return { ok: false, error: 'That lead is gone.' }
  return {
    ok: true,
    data: {
      // Dates and JSON as plain data for the client.
      lead: JSON.parse(JSON.stringify(detail.lead)) as LeadProfileData,
      businessName: business?.name || 'your business',
      hasGeminiKey: detail.hasGeminiKey,
      projectPanel,
      callGuide,
    },
  }
}

export async function nextLeadToCallAction(input: { skip?: string[]; timeZone?: string }): Promise<Result<NextLead>> {
  const auth = await onAuthenticateUser()
  if (!auth.user) return { ok: false, error: 'Sign in again.' }
  const skip = Array.isArray(input?.skip) ? input.skip.filter((id): id is string => typeof id === 'string' && UUID.test(id)).slice(0, 100) : []
  let timeZone = 'UTC'
  try {
    if (typeof input?.timeZone === 'string' && input.timeZone) {
      new Intl.DateTimeFormat('en-US', { timeZone: input.timeZone })
      timeZone = input.timeZone
    }
  } catch {
    // Not a real zone: UTC.
  }
  try {
    return { ok: true, data: await pickNextLead(auth.user.id, { timeZone, skip }) }
  } catch (error) {
    console.error('[lead] next lead failed', error)
    return { ok: false, error: 'Could not pick a lead right now. Try again.' }
  }
}
