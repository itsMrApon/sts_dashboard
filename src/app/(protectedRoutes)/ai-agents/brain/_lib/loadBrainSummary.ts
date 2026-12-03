import 'server-only'
import { listAssistants } from '@/actions/assistants'
import { liveSessionsForSite, loadBusinessOffers, loadUpcomingLiveSessions } from '@/lib/business/businessOffers'
import { siteContentFromLegacy } from '@/lib/business/siteContent'
import { MEMORY_AREAS, type MemoryArea } from '@/lib/brain/memory/memoryTypes'
import { prismaClient } from '@/lib/prismaClient'
import { getBusinessServices } from '@/lib/services/serviceConfig'
import { loadServicesContext } from '../../../services/_lib/servicesContext'

/** One assistant on the Brain map: who reads the brain. */
export type BrainAssistant = { id: string; name: string }

/** The services the brain feeds, and whether each is on. */
export type BrainFeeds = { chat: boolean; voice: boolean; form: boolean; tour: boolean }

/** Everything the Brain map shows, counted on the server so the map stays a thin client. */
export type BrainSummary = {
  businessName: string
  status: 'DRAFT' | 'PUBLISHED' | 'STALE'
  publishedAt: string | null
  assistants: BrainAssistant[]
  feeds: BrainFeeds
  menu: { items: number }
  docs: { count: number }
  links: { platforms: string[] }
  live: { enabled: boolean; shown: number }
  contact: { ready: boolean }
  reviews: { approved: number; average: number | null }
  memory: { kept: number; waiting: number; latest: string | null; byArea: Record<MemoryArea, { kept: number; waiting: number }> }
  finance: { keyDates: number; priced: number }
  ops: { hours: string }
}

/** Loads the business brain's parts for the signed-in creator (redirects like every /services page). */
export async function loadBrainSummary(): Promise<BrainSummary> {
  const { business, user } = await loadServicesContext()
  const [workspace, offers, liveSessions, assistants, services, reviewRows, memoryCounts, latestMemory] = await Promise.all([
    prismaClient.workspace.findUnique({
      where: { id: business.workspaceId },
      select: {
        contextStatus: true,
        contextVertical: true,
        contextCoreJson: true,
        contextIndustryJson: true,
        contextSocialJson: true,
        publishedAt: true,
      },
    }),
    loadBusinessOffers(business.publishProfileId),
    loadUpcomingLiveSessions(business.publishProfileId, ''),
    listAssistants(),
    getBusinessServices(business.workspaceId),
    prismaClient.review.findMany({
      where: { userId: user.id, status: 'APPROVED' },
      select: { rating: true },
      take: 300,
    }),
    prismaClient.brainMemory.groupBy({ by: ['status', 'area'], where: { userId: user.id, status: { in: ['APPROVED', 'SUGGESTED'] } }, _count: true }),
    prismaClient.brainMemory.findFirst({
      where: { userId: user.id, status: 'APPROVED' },
      orderBy: { approvedAt: { sort: 'desc', nulls: 'last' } },
      select: { title: true },
    }),
  ])
  const memoryCount = (status: string, area?: string) =>
    memoryCounts.filter((row) => row.status === status && (!area || row.area === area)).reduce((sum, row) => sum + row._count, 0)
  const byArea = Object.fromEntries(
    MEMORY_AREAS.map((area) => [area, { kept: memoryCount('APPROVED', area), waiting: memoryCount('SUGGESTED', area) }]),
  ) as Record<MemoryArea, { kept: number; waiting: number }>

  const site = siteContentFromLegacy({
    businessName: business.name,
    vertical: workspace?.contextVertical ?? null,
    core: workspace?.contextCoreJson,
    industry: workspace?.contextIndustryJson,
    social: workspace?.contextSocialJson,
  })

  const activeServices = site.services.filter((service) => service.active).length
  const shownLive = liveSessionsForSite(liveSessions, site.live)
  const rated = reviewRows.map((row) => row.rating).filter((rating): rating is number => typeof rating === 'number')
  const status = workspace?.contextStatus
  const footer = site.footer

  return {
    businessName: business.name,
    status: status === 'PUBLISHED' || status === 'STALE' ? status : 'DRAFT',
    publishedAt: workspace?.publishedAt?.toISOString() ?? null,
    assistants: assistants.map((assistant) => ({ id: assistant.id, name: assistant.name })),
    feeds: {
      chat: services.chat.enabled && Boolean(services.chat.agent),
      voice: services.speak.enabled && Boolean(services.speak.agent),
      form: services.form.enabled && Boolean(services.form.agent),
      tour: Boolean(services.tour.agent),
    },
    menu: { items: offers.length + activeServices },
    docs: { count: site.docs.length },
    links: { platforms: site.social.accounts.map((account) => account.platform) },
    live: { enabled: site.live.enabled, shown: shownLive.length },
    contact: { ready: Boolean(footer.phone || footer.email) },
    reviews: {
      approved: reviewRows.length,
      average: rated.length ? Math.round((rated.reduce((sum, rating) => sum + rating, 0) / rated.length) * 10) / 10 : null,
    },
    memory: { kept: memoryCount('APPROVED'), waiting: memoryCount('SUGGESTED'), latest: latestMemory?.title ?? null, byArea },
    finance: { keyDates: site.keyDates.length, priced: site.services.filter((service) => service.active && service.price.trim()).length },
    ops: { hours: footer.hours },
  }
}
