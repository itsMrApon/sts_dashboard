import 'server-only'
import { headers } from 'next/headers'
import { prismaClient } from '@/lib/prismaClient'
import { loadBusinessOffers, loadUpcomingLiveSessions, type BusinessOffer, type LiveSession } from '@/lib/business/businessOffers'
import { siteContentFromLegacy, type BusinessSiteContent } from '@/lib/business/siteContent'
import { publicBaseUrl } from '@/lib/offers/publicBaseUrl'
import { loadPublicBusiness, type PublicServiceLinks } from '@/lib/public/publicService'
import { listReviews, loadReviewSettings, type ReviewView } from '@/lib/reviews/reviews'
import { loadServicesContext } from '../../../services/_lib/servicesContext'

export type SiteStatus = 'DRAFT' | 'PUBLISHED' | 'STALE'

/** Menu, Docs, Links, Live and Contact all edit the same site content, with one Save & publish. */
export type SitePartsData = {
  businessName: string
  description: string | null
  /** The hosted business site (/business/<room>). */
  publicHref: string
  links: PublicServiceLinks
  offers: BusinessOffer[]
  content: BusinessSiteContent
  status: SiteStatus
  publishedAt: string | null
  /** Products and projects from Projects, and which of them are on the Menu. */
  projects: { id: string; title: string; kind: 'PROJECT' | 'PRODUCT' }[]
  linkedProjectIds: string[]
  liveSessions: LiveSession[]
}

export type ReviewsData = {
  reviews: ReviewView[]
  settings: { autoRequest: boolean; delayDays: number }
  /** Review links are built on this origin. */
  baseUrl: string
}

async function appOrigin(): Promise<string> {
  if (process.env.NEXT_PUBLIC_APP_URL) return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '')
  const list = await headers()
  const host = list.get('x-forwarded-host') ?? list.get('host') ?? 'localhost:3000'
  const proto = list.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}`
}

/** Everything the part popups on the Brain map edit, loaded once with the map. */
export async function loadPartsData(): Promise<{ site: SitePartsData; reviews: ReviewsData }> {
  const { business, user } = await loadServicesContext()
  const origin = await appOrigin()
  const [workspace, projects, linked, offers, publicBusiness, liveSessions, reviews, reviewSettings] = await Promise.all([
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
    prismaClient.webinar.findMany({
      where: { presenterId: user.id, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      select: { id: true, title: true, kind: true },
    }),
    prismaClient.publishProduct.findMany({ where: { publishProfileId: business.publishProfileId }, select: { webinarId: true } }),
    loadBusinessOffers(business.publishProfileId),
    // The preview's hero buttons link to the services that are on, like the hosted site.
    loadPublicBusiness(business.roomName),
    loadUpcomingLiveSessions(business.publishProfileId, origin),
    listReviews(user.id),
    loadReviewSettings(user.id),
  ])

  return {
    site: {
      businessName: business.name,
      description: business.description,
      publicHref: `/business/${encodeURIComponent(business.roomName)}`,
      links: publicBusiness?.links ?? {},
      offers,
      content: siteContentFromLegacy({
        businessName: business.name,
        vertical: workspace?.contextVertical ?? null,
        core: workspace?.contextCoreJson,
        industry: workspace?.contextIndustryJson,
        social: workspace?.contextSocialJson,
      }),
      status: workspace?.contextStatus ?? 'DRAFT',
      publishedAt: workspace?.publishedAt?.toISOString() ?? null,
      projects,
      linkedProjectIds: linked.map((row) => row.webinarId),
      liveSessions,
    },
    reviews: { reviews, settings: reviewSettings, baseUrl: publicBaseUrl() || process.env.NEXT_PUBLIC_APP_URL || origin },
  }
}
