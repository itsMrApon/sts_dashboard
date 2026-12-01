import 'server-only'
import { listAssistants } from '@/actions/assistants'
import { liveSessionsForSite, loadBusinessOffers, loadUpcomingLiveSessions } from '@/lib/business/businessOffers'
import { siteContentFromLegacy } from '@/lib/business/siteContent'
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
  menu: { items: number; offers: number; services: number }
  docs: { count: number; names: string[] }
  links: { platforms: string[] }
  live: { enabled: boolean; upcoming: number; shown: number; next: { title: string; startsAt: string } | null }
  contact: { phone: string; email: string; hours: string; ready: boolean }
  reviews: {
    approved: number
    waiting: number
    average: number | null
    latest: { name: string | null; rating: number | null; text: string } | null
  }
}

/** Loads the business brain's parts for the signed-in creator (redirects like every /services page). */
export async function loadBrainSummary(): Promise<BrainSummary> {
  const { business, user } = await loadServicesContext()
  const [workspace, offers, liveSessions, assistants, services, reviewRows] = await Promise.all([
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
      where: { userId: user.id, status: { in: ['APPROVED', 'SUBMITTED'] } },
      orderBy: [{ submittedAt: { sort: 'desc', nulls: 'last' } }],
      select: { status: true, rating: true, text: true, customerName: true },
      take: 300,
    }),
  ])

  const site = siteContentFromLegacy({
    businessName: business.name,
    vertical: workspace?.contextVertical ?? null,
    core: workspace?.contextCoreJson,
    industry: workspace?.contextIndustryJson,
    social: workspace?.contextSocialJson,
  })

  const activeServices = site.services.filter((service) => service.active).length
  const shownLive = liveSessionsForSite(liveSessions, site.live)
  const nextLive = shownLive[0] ?? liveSessions[0] ?? null

  const approved = reviewRows.filter((row) => row.status === 'APPROVED')
  const rated = approved.map((row) => row.rating).filter((rating): rating is number => typeof rating === 'number')
  const latest = approved.find((row) => row.text?.trim()) ?? null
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
    menu: { items: offers.length + activeServices, offers: offers.length, services: activeServices },
    docs: { count: site.docs.length, names: site.docs.map((doc) => doc.name).filter(Boolean).slice(0, 3) },
    links: { platforms: site.social.accounts.map((account) => account.platform) },
    live: {
      enabled: site.live.enabled,
      upcoming: liveSessions.length,
      shown: shownLive.length,
      next: nextLive ? { title: nextLive.title, startsAt: nextLive.startsAt } : null,
    },
    contact: {
      phone: footer.phone,
      email: footer.email,
      hours: footer.hours,
      ready: Boolean(footer.phone || footer.email),
    },
    reviews: {
      approved: approved.length,
      waiting: reviewRows.length - approved.length,
      average: rated.length ? Math.round((rated.reduce((sum, rating) => sum + rating, 0) / rated.length) * 10) / 10 : null,
      // Text stays exactly as the customer wrote it (Bangla included).
      latest: latest ? { name: latest.customerName, rating: latest.rating, text: latest.text ?? '' } : null,
    },
  }
}
