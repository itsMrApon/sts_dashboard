'use server'

import { revalidatePath } from 'next/cache'
import { onAuthenticateUser } from '@/actions/auth'
import { prismaClient } from '@/lib/prismaClient'
import { buildTourPage } from '@/lib/wizard/buildTourPage'
import { getWizardForOwner } from '@/lib/wizard/wizardRepo'
import { pageLabel } from '@/lib/wizard/tourPages'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { getBusinessServices } from '@/lib/services/serviceConfig'
import { PAID_ACCESS_ERROR, userCanGoLive } from '@/lib/billing/paidAccess'
import { getWebsiteConnection } from '@/lib/embed/websiteConnection'
import { WEBSITE_REQUIRED_ERROR } from '@/lib/embed/websiteConnectionShared'
import { pregenerateClips, pruneStaleClips } from '@/lib/wizard/wizardAudio'
import {
  WIZARD_LIMITS,
  isWizardLanguage,
  isWizardShape,
  isWizardThemeId,
  isWizardVoice,
  sanitizeSteps,
  sanitizeWizardSettings,
  type VoiceWizardStep,
  type WizardSettings,
  type WizardLanguage,
  type WizardShape,
  type WizardThemeId,
} from '@/lib/wizard/types'

type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }

function revalidateWizard(webinarId: string | null) {
  revalidatePath('/services/wizard')
  revalidatePath('/ai-agents/assistants')
  if (webinarId) {
    // A product's own profile: its settings and share page.
    revalidatePath(`/projects/${webinarId}`)
    revalidatePath('/o/[slug]', 'page')
  }
}

async function requireUserId(): Promise<string | null> {
  const auth = await onAuthenticateUser()
  return auth.user?.id ?? null
}

export type VoiceWizardUpdate = {
  name: string
  guideName: string
  language: WizardLanguage
  voice: string
  theme: WizardThemeId
  shape: WizardShape
  steps: VoiceWizardStep[]
  settings: WizardSettings
}

export async function updateVoiceWizard(
  slug: string,
  input: VoiceWizardUpdate,
): Promise<ActionResult<{ steps: VoiceWizardStep[] }>> {
  const userId = await requireUserId()
  if (!userId) return { ok: false, error: 'UNAUTHENTICATED' }
  const existing = await getWizardForOwner(slug, userId)
  if (!existing) return { ok: false, error: 'Wizard not found' }

  const name = input.name?.trim().slice(0, WIZARD_LIMITS.name)
  if (!name) return { ok: false, error: 'Wizard name is required' }
  const business = await getCreatorBusiness(userId)
  const workspaceId = business?.workspaceId ?? null

  const steps = sanitizeSteps(input.steps)
  if (steps.length === 0) return { ok: false, error: 'Add at least one step with text' }
  const voice = isWizardVoice(input.voice) ? input.voice : existing.voice

  await prismaClient.voiceWizard.update({
    where: { id: existing.id },
    data: {
      name,
      guideName: input.guideName?.trim().slice(0, WIZARD_LIMITS.guideName) || 'Nova',
      workspaceId,
      language: isWizardLanguage(input.language) ? input.language : existing.language,
      voice,
      theme: isWizardThemeId(input.theme) ? input.theme : existing.theme,
      shape: isWizardShape(input.shape) ? input.shape : existing.shape,
      steps,
      settings: sanitizeWizardSettings(input.settings),
    },
  })
  await pruneStaleClips(existing.id, voice, steps)

  // A website's pages are one tour: guide, language, voice, look and playback are the same on each.
  if (!existing.webinarId) {
    const shared = await prismaClient.voiceWizard.findFirst({ where: { id: existing.id }, select: { guideName: true, language: true, theme: true, shape: true, settings: true } })
    const others = await prismaClient.voiceWizard.findMany({
      where: { userId, webinarId: null, NOT: { id: existing.id } },
      select: { id: true, steps: true },
    })
    if (shared && others.length) {
      await prismaClient.voiceWizard.updateMany({
        where: { id: { in: others.map((other) => other.id) } },
        data: { ...shared, settings: shared.settings ?? {}, voice },
      })
      // A new voice means new recordings: drop the old ones (they record again on first play).
      if (voice !== existing.voice) {
        await Promise.all(others.map((other) => pruneStaleClips(other.id, voice, sanitizeSteps(other.steps))))
      }
    }
  }

  revalidateWizard(existing.webinarId)
  return { ok: true, steps }
}

export async function setVoiceWizardPublished(
  slug: string,
  published: boolean,
): Promise<ActionResult<{ audioFailures: number; audioKeyMissing: boolean }>> {
  const userId = await requireUserId()
  if (!userId) return { ok: false, error: 'UNAUTHENTICATED' }
  const wizard = await getWizardForOwner(slug, userId)
  if (!wizard) return { ok: false, error: 'Wizard not found' }
  if (published && wizard.steps.length === 0) return { ok: false, error: 'Add steps before publishing' }
  if (published && !(await userCanGoLive(userId))) return { ok: false, error: PAID_ACCESS_ERROR }
  // The business tour needs its Tour assistant (product tours use the product's own agent).
  if (published && !wizard.webinarId) {
    const business = await getCreatorBusiness(userId)
    const tour = business ? (await getBusinessServices(business.workspaceId)).tour : null
    if (!tour?.agent) return { ok: false, error: 'Pick a Tour assistant first (AI Agents → New assistant → Tour).' }
    if (!wizard.isPublished && business && !(await getWebsiteConnection(business.roomName)).connected) {
      return { ok: false, error: WEBSITE_REQUIRED_ERROR }
    }
  }

  // Pre-render narration so the first visitor gets instant audio (English / Cartesia only).
  const { failed, missingKey } =
    published && wizard.language === 'en'
      ? await pregenerateClips(wizard.id, userId, wizard.voice, wizard.steps)
      : { failed: 0, missingKey: false }

  await prismaClient.voiceWizard.update({
    where: { id: wizard.id },
    data: { isPublished: published, publishedAt: published ? new Date() : null },
  })
  revalidateWizard(wizard.webinarId)
  return { ok: true, audioFailures: failed, audioKeyMissing: missingKey }
}

/**
 * AI Agents → Tour assistant → "+ Page": the assistant reads that page of your website, writes
 * what it says at each section and records the voice. `replace` rewrites a page that is already
 * in the tour (a new Tour assistant's first page).
 */
export async function buildTourPageFromLink(input: {
  link: string
  replace?: boolean
}): Promise<ActionResult<{ slug: string; pagePath: string; sections: number; recorded: boolean; note: string | null }>> {
  const userId = await requireUserId()
  if (!userId) return { ok: false, error: 'UNAUTHENTICATED' }
  const link = typeof input?.link === 'string' ? input.link.slice(0, 500) : ''
  if (!link.trim()) return { ok: false, error: 'Paste a page of your website.' }
  const business = await getCreatorBusiness(userId)
  if (!business) return { ok: false, error: 'Set up your business first.' }
  const result = await buildTourPage(business, link, { replace: input.replace === true, record: true })
  if (result.ok) revalidateWizard(null)
  return result
}

/** Removes one page from the website tour. Add it again from its link to rebuild it. */
export async function deleteWebsiteTourPage(slug: string): Promise<ActionResult<{ pagePath: string }>> {
  const userId = await requireUserId()
  if (!userId) return { ok: false, error: 'UNAUTHENTICATED' }
  const wizard = await getWizardForOwner(slug, userId)
  if (!wizard || wizard.webinarId) return { ok: false, error: 'Tour not found' }
  await prismaClient.voiceWizard.delete({ where: { id: wizard.id } })
  revalidateWizard(null)
  return { ok: true, pagePath: pageLabel(wizard.pagePath) }
}
