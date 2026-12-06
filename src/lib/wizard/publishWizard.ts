import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import { getWizardForOwner } from '@/lib/wizard/wizardRepo'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { getBusinessServices } from '@/lib/services/serviceConfig'
import { PAID_ACCESS_ERROR, userCanGoLive } from '@/lib/billing/paidAccess'
import { getWebsiteConnection } from '@/lib/embed/websiteConnection'
import { WEBSITE_REQUIRED_ERROR } from '@/lib/embed/websiteConnectionShared'
import { pregenerateClips } from '@/lib/wizard/wizardAudio'

export type PublishWizardResult =
  | { ok: true; webinarId: string | null; audioFailures: number; audioKeyMissing: boolean }
  | { ok: false; error: string }

/**
 * Turns one tour (a website page, or a product's tour) on or off for its owner. Shared by the
 * dashboard, the CLI and the creator's AI agent, so every path checks the same things: steps,
 * paid access, the Tour assistant and the website connection. Turning on records the voice first.
 */
export async function setWizardPublishedForOwner(userId: string, slug: string, published: boolean): Promise<PublishWizardResult> {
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
    published && wizard.language === 'en' ? await pregenerateClips(wizard.id, userId, wizard.voice, wizard.steps) : { failed: 0, missingKey: false }

  await prismaClient.voiceWizard.update({
    where: { id: wizard.id },
    data: { isPublished: published, publishedAt: published ? new Date() : null },
  })
  return { ok: true, webinarId: wizard.webinarId, audioFailures: failed, audioKeyMissing: missingKey }
}
