'use server'

import { revalidatePath, revalidateTag } from 'next/cache'
import { onAuthenticateUser } from '@/actions/auth'
import { refreshLeadResearch, refreshLeadWebsiteScrape } from '@/actions/callIntel'
import { prismaClient } from '@/lib/prismaClient'

type Result = { ok: true; note?: string } | { ok: false; error: string }

/**
 * Lead → Automation → From WhatsApp: the creator approves researching a lead the WhatsApp AI
 * collected (company, email, website), or skips it. Approving runs the web research and, with a
 * website, the site scan; the WhatsApp AI then reads what was found the next time they write.
 */

async function ownLead(leadId: string) {
  const auth = await onAuthenticateUser()
  if (!auth.user || typeof leadId !== 'string') return null
  return prismaClient.callIntelLead.findFirst({
    where: { id: leadId, userId: auth.user.id },
    select: { id: true, website: true },
  })
}

function revalidate(leadId: string) {
  revalidatePath('/lead', 'layout')
  revalidatePath(`/lead/${leadId}`)
  revalidateTag('lead-dashboard')
}

export async function approveLeadResearch(leadId: string): Promise<Result> {
  const lead = await ownLead(leadId)
  if (!lead) return { ok: false, error: 'Lead not found' }
  await prismaClient.callIntelLead.update({ where: { id: lead.id }, data: { researchReview: 'APPROVED' } })
  const research = await refreshLeadResearch(lead.id)
  // The site scan needs the scrape worker; research alone is still worth keeping.
  const scan = lead.website ? await refreshLeadWebsiteScrape(lead.id) : null
  revalidate(lead.id)
  if (!research.ok) return { ok: false, error: research.error }
  return { ok: true, note: scan && !scan.ok ? `Researched. The website scan did not run: ${scan.error}` : undefined }
}

export async function skipLeadResearch(leadId: string): Promise<Result> {
  const lead = await ownLead(leadId)
  if (!lead) return { ok: false, error: 'Lead not found' }
  await prismaClient.callIntelLead.update({ where: { id: lead.id }, data: { researchReview: 'SKIPPED' } })
  revalidate(lead.id)
  return { ok: true }
}
