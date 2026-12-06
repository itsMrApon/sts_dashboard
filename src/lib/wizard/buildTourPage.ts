import 'server-only'
import { prismaClient } from '@/lib/prismaClient'
import type { CreatorBusiness } from '@/lib/business/creatorBusiness'
import { getWebsiteConnection } from '@/lib/embed/websiteConnection'
import { getBusinessServices } from '@/lib/services/serviceConfig'
import { draftPageTourSteps } from '@/lib/wizard/draftSteps'
import { readTourPage } from '@/lib/wizard/tourPageRead'
import { isPagePattern, normalizePagePath, pageLabel, pageMatches } from '@/lib/wizard/tourPages'
import { createWizardRecord } from '@/lib/wizard/wizardRepo'
import { pregenerateClips } from '@/lib/wizard/wizardAudio'
import { isWizardLanguage, type WizardLanguage } from '@/lib/wizard/types'

/**
 * The website tour is built by the Tour assistant, one page at a time: read the page's tagged
 * sections (`data-sts-step`), write what the guide says for each in the assistant's own voice,
 * and record the voice once. Visitors then hear the stored clip when they reach a section.
 */

/** Pages per website: enough for every page type of a site, few enough to keep up. */
export const WEBSITE_TOUR_LIMIT = 30
/** Sections with next to no words (a logo strip, a video) get no line of their own. */
const MIN_SECTION_TEXT = 20

export type BuildTourPageResult =
  | { ok: true; slug: string; pagePath: string; sections: number; recorded: boolean; note: string | null }
  | { ok: false; error: string }

const bareHost = (host: string) => host.toLowerCase().replace(/^www\./u, '')

/** A link the creator pasted (full address or `/path`) as a page of their connected website. */
export function pagePathOnWebsite(origin: string, link: string): { ok: true; path: string } | { ok: false; error: string } {
  const value = link.trim()
  if (/^https?:\/\//iu.test(value)) {
    let url: URL
    try {
      url = new URL(value)
    } catch {
      return { ok: false, error: 'That link is not a valid address.' }
    }
    if (bareHost(url.host) !== bareHost(new URL(origin).host)) {
      return { ok: false, error: `That page is not on your website (${new URL(origin).host}).` }
    }
  }
  const path = normalizePagePath(value)
  if (!path) return { ok: false, error: 'Paste a page of your website, like https://yoursite.com/pricing' }
  if (isPagePattern(path)) return { ok: false, error: 'Paste one real page. Each page gets its own sections.' }
  return { ok: true, path }
}

/**
 * Builds the tour for one page. `replace` rewrites a page that already has a tour (a new Tour
 * assistant writing its own lines); otherwise an existing page is left alone. `record` stores the
 * voice now (English); without it the voice is recorded when the page is turned on.
 */
export async function buildTourPage(
  business: CreatorBusiness,
  link: string,
  options: { replace: boolean; record: boolean },
): Promise<BuildTourPageResult> {
  const [connection, services] = await Promise.all([getWebsiteConnection(business.roomName), getBusinessServices(business.workspaceId)])
  const tourAgent = services.tour.agent
  if (!tourAgent) return { ok: false, error: 'Make a Tour assistant first (AI Agents → New assistant → Tour).' }
  if (!connection.origin) return { ok: false, error: 'Connect your website first (Services → Connection).' }
  const target = pagePathOnWebsite(connection.origin, link)
  if (!target.ok) return target
  const pagePath = target.path

  const tours = await prismaClient.voiceWizard.findMany({
    where: { userId: business.userId, webinarId: null },
    orderBy: { createdAt: 'asc' },
    select: { id: true, slug: true, pagePath: true, guideName: true, language: true, voice: true, theme: true, shape: true, settings: true },
  })
  const existing = tours.find((tour) => (tour.pagePath || '/') === pagePath) ?? null
  if (existing && !options.replace) return { ok: false, error: `${pageLabel(pagePath)} is already in your tour. Pick it to edit its sections.` }
  if (!existing && tours.length >= WEBSITE_TOUR_LIMIT) return { ok: false, error: `Up to ${WEBSITE_TOUR_LIMIT} pages.` }

  const read = await readTourPage(business, pagePath)
  if (!read.ok) return { ok: false, error: `Could not read ${pageLabel(pagePath)}: ${read.error}` }
  const sections = read.sections.filter((section) => section.text.length >= MIN_SECTION_TEXT)
  if (!sections.length) {
    return {
      ok: false,
      error: read.sections.length
        ? `The sections on ${pageLabel(pagePath)} have almost no text to talk about.`
        : `No tour sections on ${pageLabel(pagePath)}. Wrap each section of the page in data-sts-step="name" (the page must be rendered on the server).`,
    }
  }

  // Guide, language, voice, look and playback are the same on every page: copied from the first.
  const look = existing ?? tours[0] ?? null
  const language: WizardLanguage = isWizardLanguage(look?.language) ? look.language : tourAgent.language === 'bn' ? 'bn' : 'en'
  const guideName = look?.guideName || 'Nova'
  const draft = await draftPageTourSteps({
    userId: business.userId,
    workspaceId: business.workspaceId,
    pageLabel: pageLabel(pagePath),
    guideName,
    language,
    persona: tourAgent.systemPrompt ?? '',
    sections,
  })

  const wizard =
    existing ??
    (await createWizardRecord({
      userId: business.userId,
      name: `${business.name} · ${pageLabel(pagePath)}`.slice(0, 255),
      workspaceId: business.workspaceId,
      language,
      guideName,
      pagePath,
    }))
  const updated = await prismaClient.voiceWizard.update({
    where: { id: wizard.id },
    data: {
      steps: draft.steps,
      ...(look && !existing ? { voice: look.voice, theme: look.theme, shape: look.shape, settings: look.settings ?? {} } : {}),
    },
    select: { id: true, slug: true, voice: true, isPublished: true },
  })

  // A live page must never play lines it has no voice for: record now when asked, or when live.
  let recorded = false
  let note = draft.source === 'ai' ? null : `Used the page text as written (${draft.note ?? 'the AI did not answer'}).`
  if (language === 'en' && (options.record || updated.isPublished)) {
    const clips = await pregenerateClips(updated.id, business.userId, updated.voice, draft.steps)
    recorded = !clips.missingKey && clips.failed === 0
    if (clips.missingKey) note = [note, 'Add a Cartesia key in AI Agents → Config to record the voice; until then the browser voice reads it.'].filter(Boolean).join(' ')
    else if (clips.failed) note = [note, `${clips.failed} line(s) didn't record; they'll record on first play.`].filter(Boolean).join(' ')
  }
  return { ok: true, slug: updated.slug, pagePath, sections: sections.length, recorded, note }
}

/**
 * Your site reported a page with tour sections that has no tour yet: the Tour assistant drafts
 * it once (read on the server, never from what the browser sent). It stays off until you turn it
 * on, and its voice is recorded then. Never throws.
 */
export async function draftReportedPage(business: CreatorBusiness, path: string): Promise<void> {
  try {
    if (isPagePattern(path)) return
    const tours = await prismaClient.voiceWizard.findMany({
      where: { userId: business.userId, webinarId: null },
      select: { pagePath: true },
    })
    if (tours.length >= WEBSITE_TOUR_LIMIT || tours.some((tour) => pageMatches(tour.pagePath || '/', path))) return
    if (!(await getBusinessServices(business.workspaceId)).tour.agent) return
    // Once per page, ever: whoever sets readAt first drafts it.
    const claimed = await prismaClient.websitePage.updateMany({
      where: { workspaceId: business.workspaceId, path, readAt: null },
      data: { readAt: new Date() },
    })
    if (claimed.count !== 1) return
    const result = await buildTourPage(business, path, { replace: false, record: false })
    if (!result.ok) console.info('[tour] new page not drafted', path, result.error)
  } catch (error) {
    console.warn('[tour] drafting a reported page failed', path, error)
  }
}
