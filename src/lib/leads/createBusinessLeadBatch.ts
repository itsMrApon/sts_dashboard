/**
 * Pull up to 10 new Serper Maps businesses and attach a LeadSearchBatch.
 * Scraping is optional: cron (7am) scrapes the batch; manual refresh does not.
 */

import type { LeadSearchBatchSource } from '@prisma/client'
import { prismaClient } from '@/lib/prismaClient'
import { ingestBusinessLeadForUser } from '@/lib/leads/ingestBusinessLead'
import { mapCenterOf, searchSerperMaps, type SerperMapPlace } from '@/lib/leads/serperMaps'
import { scrapeLeadWebsitesManaged } from '@/lib/leads/scrapeAgentSupervisor'

export const BUSINESS_BATCH_SIZE = 10
/** Google Maps pages read per run (20 businesses each) before giving up on new ones. */
const MAX_MAPS_PAGES = 5

/** Maps had nothing new for this search: every business it returned is already a lead. */
export class NoNewPlacesError extends Error {
  constructor() {
    super(`No new Maps businesses found in the first ${MAX_MAPS_PAGES * 20} results (all already saved or outreached). Try a different location or type.`)
    this.name = 'NoNewPlacesError'
  }
}

export type CreateBusinessLeadBatchResult = {
  batchId: string
  count: number
  created: number
  scraped: number
  scrapeFailed: number
  location: string
  niche: string
}


/** Batches for the List's batch menu. Old batches and their leads are kept; the menu shows the last 30. */
export async function listRecentLeadSearchBatches(userId: string) {
  const batches = await prismaClient.leadSearchBatch.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: 30,
    select: {
      id: true,
      location: true,
      niche: true,
      source: true,
      createdAt: true,
      _count: { select: { leads: true } },
    },
  })
  return batches.map((b) => ({
    id: b.id,
    location: b.location,
    niche: b.niche,
    source: b.source,
    createdAt: b.createdAt.toISOString(),
    leadCount: b._count.leads,
  }))
}

/**
 * Create a new batch of up to 10 never-seen (or still NEW & unbatched) Maps leads.
 * Pass scrape: false for fast manual refresh; cron should scrape: true.
 */
export async function createBusinessLeadBatch(options: {
  userId: string
  location: string
  niche: string
  apiKey: string
  source: LeadSearchBatchSource
  defaultAgentId?: string | null
  /** Default true. Manual Business refresh should set false. */
  scrape?: boolean
  /** How many new businesses to keep (Lead → Automation → Find), up to 20. */
  batchSize?: number
  /** Add to this batch instead of making a new one (the Default search fills one over days). */
  batchId?: string
}): Promise<CreateBusinessLeadBatchResult> {
  const location = options.location.trim()
  const niche = options.niche.trim()
  if (!location || !niche) {
    throw new Error('Location and niche are required')
  }
  const shouldScrape = options.scrape !== false

  const wanted = Math.min(20, Math.max(1, options.batchSize ?? BUSINESS_BATCH_SIZE))
  const selected: SerperMapPlace[] = []
  const seen = new Set<string>()

  // The same search returns the same first 20 every day, so once those are saved the next pages
  // are read, until enough new businesses are found or Google runs out.
  let ll: string | null = null
  for (let page = 1; page <= MAX_MAPS_PAGES && selected.length < wanted; page++) {
    // Serper pages past the first only with a map center, taken from the first page.
    if (page > 1 && !ll) break
    const found = await searchSerperMaps({ apiKey: options.apiKey, niche, location, limit: 20, page, ll: ll ?? undefined })
    if (page === 1) ll = mapCenterOf(found)
    const places = found.filter((place) => place.placeId && !seen.has(place.placeId))
    if (places.length === 0) break
    for (const place of places) seen.add(place.placeId)

    const existing = await prismaClient.callIntelLead.findMany({
      where: { userId: options.userId, source: 'BUSINESS', placeId: { in: places.map((p) => p.placeId) } },
      select: { placeId: true, outboundStatus: true, searchBatchId: true },
    })
    const byPlace = new Map(existing.map((e) => [e.placeId || '', e]))

    for (const place of places) {
      if (selected.length >= wanted) break
      const prior = byPlace.get(place.placeId)
      if (!prior) {
        selected.push(place)
        continue
      }
      // Never re-serve leads already being worked or done, or already in a batch
      if (prior.outboundStatus === 'ON_PROCESS' || prior.outboundStatus === 'DONE') continue
      if (prior.searchBatchId) continue
      selected.push(place)
    }
  }

  if (selected.length === 0) throw new NoNewPlacesError()

  const batch = options.batchId
    ? { id: options.batchId }
    : await prismaClient.leadSearchBatch.create({
        data: {
          userId: options.userId,
          location,
          niche,
          source: options.source,
        },
        select: { id: true },
      })

  let created = 0
  const leadTargets: Array<{
    leadId: string
    website: string | null
    name: string
    company: string | null
  }> = []

  for (const place of selected) {
    const result = await ingestBusinessLeadForUser({
      userId: options.userId,
      place,
      defaultAgentId: options.defaultAgentId || null,
    })
    if (result.created) created++

    await prismaClient.callIntelLead.update({
      where: { id: result.leadId },
      data: {
        searchBatchId: batch.id,
        outboundStatus: 'NEW',
        source: 'BUSINESS',
      },
    })

    leadTargets.push({
      leadId: result.leadId,
      website: place.website,
      name: place.title,
      company: place.title,
    })
  }

  if (!shouldScrape) {
    return {
      batchId: batch.id,
      count: leadTargets.length,
      created,
      scraped: 0,
      scrapeFailed: 0,
      location,
      niche,
    }
  }

  const scrapeTargets = leadTargets
    .filter((t) => t.website?.trim())
    .map((t) => ({
      leadId: t.leadId,
      userId: options.userId,
      website: t.website!.trim(),
      name: t.name,
      company: t.company,
    }))

  const scrape = await scrapeLeadWebsitesManaged(scrapeTargets)

  return {
    batchId: batch.id,
    count: leadTargets.length,
    created,
    scraped: scrape.scraped,
    scrapeFailed: scrape.failed,
    location,
    niche,
  }
}
