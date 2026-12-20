'use server'

import { revalidatePath } from 'next/cache'
import { onAuthenticateUser } from '@/actions/auth'
import { prismaClient } from '@/lib/prismaClient'
import { newLinkToken } from '@/lib/leads/projectLink/leadProjectLink'
import { cleanLeadCategories, cleanLeadSources } from '@/lib/leads/projectLink/leadFit'

type Result = { ok: true } | { ok: false; error: string }

/**
 * Lead page → Send a project: the lead's personal link to one of the creator's Sales projects.
 * Sales project → Suggest for leads: which leads a project is pre-selected for.
 */

const UUID_RE = /^[0-9a-f-]{36}$/i

async function userId(): Promise<string | null> {
  const auth = await onAuthenticateUser()
  return auth.user?.id ?? null
}

/** Makes the lead's link to this project, or points their link at another project. */
export async function sendLeadProject(leadId: string, webinarId: string): Promise<Result> {
  const owner = await userId()
  if (!owner) return { ok: false, error: 'Sign in again' }
  if (!UUID_RE.test(leadId) || !UUID_RE.test(webinarId)) return { ok: false, error: 'Lead or project not found' }
  const [lead, project, existing] = await Promise.all([
    prismaClient.callIntelLead.findFirst({ where: { id: leadId, userId: owner }, select: { id: true } }),
    prismaClient.webinar.findFirst({
      where: { id: webinarId, presenterId: owner, deletedAt: null, slug: { not: null } },
      select: { id: true },
    }),
    prismaClient.leadProjectLink.findUnique({ where: { leadId }, select: { id: true, userId: true, webinarId: true } }),
  ])
  if (!lead) return { ok: false, error: 'Lead not found' }
  if (!project) return { ok: false, error: 'That project has no share link yet. Finish it in Sales first.' }

  if (!existing) {
    await prismaClient.leadProjectLink.create({ data: { userId: owner, leadId, webinarId, token: newLinkToken() } })
  } else if (existing.userId !== owner) {
    return { ok: false, error: 'Lead not found' }
  } else if (existing.webinarId !== webinarId) {
    // Same link, another project: what they did on the old one no longer applies.
    await prismaClient.leadProjectLink.update({
      where: { id: existing.id },
      data: { webinarId, sentAt: null, firstOpenedAt: null, lastOpenedAt: null, openCount: 0, chatCount: 0, callCount: 0 },
    })
  }
  revalidatePath(`/lead/${leadId}`)
  return { ok: true }
}

/** "I sent it" / "Not sent": the lead's Demo sent step. Marking sent again keeps the first date. */
export async function setLeadProjectSent(leadId: string, sent: boolean): Promise<Result> {
  const owner = await userId()
  if (!owner) return { ok: false, error: 'Sign in again' }
  if (!UUID_RE.test(leadId)) return { ok: false, error: 'Lead not found' }
  const updated = await prismaClient.leadProjectLink.updateMany({
    where: { leadId, userId: owner, ...(sent ? { sentAt: null } : {}) },
    data: { sentAt: sent ? new Date() : null },
  })
  if (!updated.count && !sent) return { ok: false, error: 'Make the link first' }
  revalidatePath(`/lead/${leadId}`)
  return { ok: true }
}

/** Sales project → Suggest for leads. */
export async function setProjectLeadFit(
  webinarId: string,
  input: { sources: string[]; categories: string[] | string },
): Promise<Result> {
  const owner = await userId()
  if (!owner) return { ok: false, error: 'Sign in again' }
  if (!UUID_RE.test(webinarId)) return { ok: false, error: 'Project not found' }
  const updated = await prismaClient.webinar.updateMany({
    where: { id: webinarId, presenterId: owner, deletedAt: null },
    data: { leadSources: cleanLeadSources(input.sources), leadCategories: cleanLeadCategories(input.categories) },
  })
  if (!updated.count) return { ok: false, error: 'Project not found' }
  return { ok: true }
}
