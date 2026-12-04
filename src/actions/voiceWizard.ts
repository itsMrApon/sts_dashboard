'use server'

import { revalidatePath } from 'next/cache'
import { onAuthenticateUser } from '@/actions/auth'
import { prismaClient } from '@/lib/prismaClient'
import { draftStepsWithAi, loadOfferFacts } from '@/lib/wizard/draftSteps'
import { createWizardRecord, getWizardForOwner } from '@/lib/wizard/wizardRepo'
import { normalizePagePath, pageLabel } from '@/lib/wizard/tourPages'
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

/** Website tours per business: enough for every page type of a site, few enough to keep up. */
const WEBSITE_TOUR_LIMIT = 30

function revalidateWizard(webinarId: string | null) {
  revalidatePath('/services/wizard')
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

export async function draftVoiceWizardSteps(input: {
  slug: string
  name: string
  guideName: string
  language: WizardLanguage
}): Promise<ActionResult<{ steps: VoiceWizardStep[]; source: 'ai' | 'template'; note?: string }>> {
  const userId = await requireUserId()
  if (!userId) return { ok: false, error: 'UNAUTHENTICATED' }
  const wizard = await getWizardForOwner(input.slug, userId)
  if (!wizard) return { ok: false, error: 'Wizard not found' }
  const business = await getCreatorBusiness(userId)
  const workspaceId = business?.workspaceId ?? null

  const draft = await draftStepsWithAi({
    userId,
    workspaceId,
    wizardName: input.name?.trim() || wizard.name,
    guideName: input.guideName?.trim() || wizard.guideName,
    language: isWizardLanguage(input.language) ? input.language : wizard.language,
    offer: wizard.webinarId ? await loadOfferFacts(wizard.webinarId) : null,
    guideBrief:
      !wizard.webinarId && workspaceId ? (await getBusinessServices(workspaceId)).tour.agent?.systemPrompt ?? null : null,
  })
  return { ok: true, ...draft }
}


/** Support → Tour: a tour for another page of your website, in the same voice and look as Home. */
export async function addWebsiteTourPage(input: { path: string }): Promise<ActionResult<{ slug: string; pagePath: string }>> {
  const userId = await requireUserId()
  if (!userId) return { ok: false, error: 'UNAUTHENTICATED' }
  const pagePath = normalizePagePath(typeof input?.path === 'string' ? input.path : '')
  if (!pagePath) return { ok: false, error: 'Type a page of your website, like /pricing or /blog/*' }
  const business = await getCreatorBusiness(userId)
  if (!business) return { ok: false, error: 'Set up your business first.' }

  const tours = await prismaClient.voiceWizard.findMany({
    where: { userId, webinarId: null },
    orderBy: { createdAt: 'asc' },
    select: { pagePath: true, guideName: true, language: true, voice: true, theme: true, shape: true, settings: true },
  })
  if (tours.some((tour) => (tour.pagePath || '/') === pagePath)) return { ok: false, error: `${pageLabel(pagePath)} already has a tour.` }
  if (tours.length >= WEBSITE_TOUR_LIMIT) return { ok: false, error: `Up to ${WEBSITE_TOUR_LIMIT} pages. Use a pattern like /blog/* for pages that share a layout.` }

  const home = tours.find((tour) => tour.pagePath === '/') ?? tours[0]
  const language: WizardLanguage = isWizardLanguage(home?.language) ? home.language : 'en'
  const created = await createWizardRecord({
    userId,
    name: `${business.name} · ${pageLabel(pagePath)}`.slice(0, 255),
    workspaceId: business.workspaceId,
    language,
    guideName: home?.guideName,
    pagePath,
  })
  if (home) {
    await prismaClient.voiceWizard.update({
      where: { id: created.id },
      data: { voice: home.voice, theme: home.theme, shape: home.shape, settings: home.settings ?? {} },
    })
  }
  revalidatePath('/services/wizard')
  return { ok: true, slug: created.slug, pagePath }
}

/** Moves a website tour to another page of your website. */
export async function setWebsiteTourPage(slug: string, path: string): Promise<ActionResult<{ pagePath: string }>> {
  const userId = await requireUserId()
  if (!userId) return { ok: false, error: 'UNAUTHENTICATED' }
  const pagePath = normalizePagePath(typeof path === 'string' ? path : '')
  if (!pagePath) return { ok: false, error: 'Type a page of your website, like /pricing or /blog/*' }
  const wizard = await getWizardForOwner(slug, userId)
  if (!wizard || wizard.webinarId) return { ok: false, error: 'Tour not found' }
  const taken = await prismaClient.voiceWizard.findFirst({
    where: { userId, webinarId: null, pagePath, NOT: { id: wizard.id } },
    select: { id: true },
  })
  if (taken) return { ok: false, error: `${pageLabel(pagePath)} already has a tour.` }
  await prismaClient.voiceWizard.update({ where: { id: wizard.id }, data: { pagePath } })
  revalidatePath('/services/wizard')
  return { ok: true, pagePath }
}

/** Removes one page's tour. Home stays: it is where every business starts. */
export async function deleteWebsiteTourPage(slug: string): Promise<ActionResult> {
  const userId = await requireUserId()
  if (!userId) return { ok: false, error: 'UNAUTHENTICATED' }
  const wizard = await getWizardForOwner(slug, userId)
  if (!wizard || wizard.webinarId) return { ok: false, error: 'Tour not found' }
  if ((wizard.pagePath || '/') === '/') return { ok: false, error: 'The Home tour stays. Turn it off instead.' }
  await prismaClient.voiceWizard.delete({ where: { id: wizard.id } })
  revalidatePath('/services/wizard')
  return { ok: true }
}
