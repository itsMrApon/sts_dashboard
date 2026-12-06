import 'server-only'
import { revalidatePath } from 'next/cache'
import { prismaClient } from '@/lib/prismaClient'
import { getCreatorBusiness, type CreatorBusiness } from '@/lib/business/creatorBusiness'
import { getBusinessServices } from '@/lib/services/serviceConfig'
import { getWebsiteOrigins } from '@/lib/embed/websiteConnection'
import { buildTourPage, cleanGivenSections, pagePathOnWebsite, WEBSITE_TOUR_LIMIT } from '@/lib/wizard/buildTourPage'
import { setWizardPublishedForOwner } from '@/lib/wizard/publishWizard'
import { listWebsiteTours } from '@/lib/wizard/wizardRepo'
import { pageLabel } from '@/lib/wizard/tourPages'
import { WIZARD_LIMITS } from '@/lib/wizard/types'
import { addCliSiteOrigins } from '@/lib/cli/cliSite'
import { normalizeOrigins } from '@/lib/embed/origin'
import { claimedElsewhereMessage } from '@/lib/embed/originClaims'
import { AgentInputError, str, type AgentTool } from '../types'

const NO_BUSINESS = 'This account has no business set up yet. Finish onboarding in sts-ai first.'

async function requireBusiness(userId: string): Promise<CreatorBusiness> {
  const business = await getCreatorBusiness(userId)
  if (!business) throw new Error(NO_BUSINESS)
  return business
}

function revalidateTour() {
  revalidatePath('/services/wizard')
  revalidatePath('/ai-agents/assistants')
}

/** A page given as a full address or a path, on one of the creator's website addresses. */
async function pageOf(business: CreatorBusiness, input: Record<string, unknown>): Promise<string> {
  const page = str(input, 'page', { max: 500, required: true })
  const origins = await getWebsiteOrigins(business.roomName)
  if (!origins.length) throw new AgentInputError('No website is connected. Run `npx @sts-ai/cli init` in the website folder first.')
  const target = pagePathOnWebsite(origins, page)
  if (!target.ok) throw new AgentInputError(target.error)
  return target.path
}

/**
 * The website tour, built page by page by the Tour assistant. The creator's AI agent (Claude Code,
 * Antigravity…) or `npx @sts-ai/cli tour` reads each page's sections from the creator's dev server
 * or repo, tags them with data-sts-step, and sends them here. New pages start off; nothing reaches
 * visitors until the creator turns a page on (here, with --on, or in AI Agents → Tour).
 */
export const TOUR_TOOLS: AgentTool[] = [
  {
    kind: 'write',
    // Approval: a new address may use the business's website key (and its AI credits).
    name: 'add_website_addresses',
    area: 'services',
    title: 'Add website addresses',
    description:
      'Adds addresses the creator’s website runs on (the live domain, www, a staging copy) to their website key, so the SDK and the tour work there. Never removes one. Waits for the creator’s OK in Notifications.',
    inputSchema: {
      type: 'object',
      properties: {
        addresses: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'string', maxLength: 300 }, description: 'e.g. ["https://your-site.com", "https://www.your-site.com"]' },
      },
      required: ['addresses'],
      additionalProperties: false,
    },
    async propose(ctx, input) {
      await requireBusiness(ctx.userId)
      const given = Array.isArray(input.addresses) ? input.addresses.filter((item): item is string => typeof item === 'string') : []
      const origins = normalizeOrigins(given)
      if (!origins.length) throw new AgentInputError('Give full addresses, like https://your-site.com')
      return { title: 'Add website addresses', detail: origins.join(', '), display: { addresses: origins }, payload: { origins } }
    },
    async apply(ctx, payload) {
      const origins = Array.isArray(payload.origins) ? payload.origins.filter((item): item is string => typeof item === 'string') : []
      const result = await addCliSiteOrigins(ctx.userId, { origins })
      if (!result.ok) {
        if (result.code === 'ORIGIN_CLAIMED') throw new AgentInputError(claimedElsewhereMessage(result.claimed))
        if (result.code === 'NO_KEY') throw new AgentInputError('The website is not set up yet: run `npx @sts-ai/cli init` in its folder.')
        throw new AgentInputError(result.code === 'NO_BUSINESS' ? NO_BUSINESS : 'Give full addresses, like https://your-site.com')
      }
      revalidatePath('/services/connection')
      return { addresses: result.allowedOrigins, added: result.added }
    },
  },
  {
    kind: 'read',
    name: 'list_tour_pages',
    area: 'services',
    title: 'List the website tour pages',
    description:
      'The website tour: the creator’s website addresses, whether a Tour assistant exists, and every page in the tour with its sections and whether it is on. Call this before build_tour_page.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    async run(ctx) {
      const business = await requireBusiness(ctx.userId)
      const [origins, services, tours, pages] = await Promise.all([
        getWebsiteOrigins(business.roomName),
        getBusinessServices(business.workspaceId),
        listWebsiteTours(ctx.userId),
        prismaClient.websitePage.findMany({ where: { workspaceId: business.workspaceId }, select: { path: true, sections: true } }),
      ])
      const sectionsOf = new Map(pages.map((page) => [page.path, page.sections]))
      const agent = services.tour.agent
      const lines = [
        `# Website tour (${tours.length}/${WEBSITE_TOUR_LIMIT} pages)`,
        `Website addresses: ${origins.length ? origins.join(', ') : 'none yet (run `npx @sts-ai/cli init`)'}`,
        `Tour assistant: ${agent ? `${agent.name} (${agent.id})` : 'none yet. Create one with create_assistant (service "tour").'}`,
        '',
        ...(tours.length
          ? tours.map((tour) => {
              const sections = sectionsOf.get(tour.pagePath) ?? []
              return `- ${pageLabel(tour.pagePath)} (${tour.pagePath}) · ${tour.isPublished ? 'ON' : 'off'} · ${tour.stepCount} lines${sections.length ? ` · sections: ${sections.join(', ')}` : ''}`
            })
          : ['No pages yet. Build one with build_tour_page.']),
      ]
      return {
        text: lines.join('\n'),
        structured: {
          origins,
          tourAssistant: agent ? { id: agent.id, name: agent.name } : null,
          pages: tours.map((tour) => ({ ...tour, sections: sectionsOf.get(tour.pagePath) ?? [] })),
        },
      }
    },
  },
  {
    kind: 'write',
    // The creator asked for it in their own terminal or agent, and new pages start off: no approval round trip.
    policy: 'direct',
    name: 'build_tour_page',
    area: 'services',
    title: 'Build a website tour page',
    description: [
      'The Tour assistant writes the tour for one page of the creator’s website: a greeting, one line per section and a "welcome back" line for each, in its own voice. The voice (English) is recorded when the page is turned on.',
      'Pass `sections` as read from the creator’s dev server or repo: each { name, text }, name = the section’s data-sts-step value (add that attribute to the section in their code first), text = the words visitors see in it.',
      'Without `sections`, the live page is read (its sections must already be tagged and rendered on the server).',
      'A new page starts off; turn it on with set_tour_page_on. `replace` rewrites a page that is already in the tour.',
    ].join(' '),
    inputSchema: {
      type: 'object',
      properties: {
        page: { type: 'string', maxLength: 500, description: 'The page: a full address on one of the website addresses, or a path like "/pricing".' },
        sections: {
          type: 'array',
          maxItems: 40,
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', maxLength: WIZARD_LIMITS.target, description: 'data-sts-step value, e.g. "pricing".' },
              text: { type: 'string', maxLength: 4000, description: 'The section’s visible text, as written (any language).' },
            },
            required: ['name', 'text'],
            additionalProperties: false,
          },
        },
        replace: { type: 'boolean', description: 'Rewrite this page if it is already in the tour.' },
      },
      required: ['page'],
      additionalProperties: false,
    },
    async propose(ctx, input) {
      const business = await requireBusiness(ctx.userId)
      const pagePath = await pageOf(business, input)
      const given = input.sections === undefined ? undefined : cleanGivenSections(input.sections)
      if (given && !given.length) throw new AgentInputError('No usable sections: each needs a name (letters, numbers, - or _) and its text.')
      return {
        title: 'Build tour page',
        detail: pageLabel(pagePath),
        display: { page: pagePath, sections: given ? given.map((section) => section.name) : 'read from the live page', replace: input.replace === true },
        payload: { pagePath, sections: given ?? null, replace: input.replace === true },
      }
    },
    async apply(ctx, payload) {
      const business = await requireBusiness(ctx.userId)
      const sections = Array.isArray(payload.sections) ? cleanGivenSections(payload.sections) : undefined
      // Recording waits for set_tour_page_on (or happens now if the page is already on), so this answers
      // well inside proxy time limits; nobody hears an off page anyway.
      const result = await buildTourPage(business, String(payload.pagePath), { replace: payload.replace === true, record: false, sections })
      if (!result.ok) throw new AgentInputError(result.error)
      revalidateTour()
      return {
        page: result.pagePath,
        slug: result.slug,
        on: result.live,
        recorded: result.recorded,
        note: result.note,
        lines: result.lines,
        next: result.live ? 'The page is on: visitors hear the new lines now.' : 'The page is off. Turn it on with set_tour_page_on when the creator is happy with the lines.',
      }
    },
  },
  {
    kind: 'write',
    // Same rule as set_service_on: switching is applied at once.
    policy: 'direct',
    name: 'set_tour_page_on',
    area: 'services',
    title: 'Turn a tour page on or off',
    description: 'Turns one page of the website tour on (visitors hear it; the voice is recorded first) or off. Needs a paid plan to turn on.',
    inputSchema: {
      type: 'object',
      properties: {
        page: { type: 'string', maxLength: 500, description: 'The page: a full address or a path like "/pricing".' },
        on: { type: 'boolean' },
      },
      required: ['page', 'on'],
      additionalProperties: false,
    },
    async propose(ctx, input) {
      const business = await requireBusiness(ctx.userId)
      const pagePath = await pageOf(business, input)
      if (typeof input.on !== 'boolean') throw new AgentInputError('"on" must be true or false.')
      const tour = (await listWebsiteTours(ctx.userId)).find((item) => item.pagePath === pagePath)
      if (!tour) throw new AgentInputError(`${pageLabel(pagePath)} is not in the tour yet. Build it with build_tour_page first.`)
      return {
        title: input.on ? 'Turn on tour page' : 'Turn off tour page',
        detail: pageLabel(pagePath),
        display: { page: pagePath, on: input.on },
        payload: { slug: tour.slug, pagePath, on: input.on },
      }
    },
    async apply(ctx, payload) {
      const result = await setWizardPublishedForOwner(ctx.userId, String(payload.slug), payload.on === true)
      if (!result.ok) throw new AgentInputError(result.error)
      revalidateTour()
      return {
        page: payload.pagePath,
        on: payload.on === true,
        ...(result.audioKeyMissing ? { note: 'No Cartesia key: visitors hear the browser voice until one is added in AI Agents → Config.' } : {}),
        ...(result.audioFailures ? { note: `${result.audioFailures} line(s) didn't record; they record on first play.` } : {}),
      }
    },
  },
]
