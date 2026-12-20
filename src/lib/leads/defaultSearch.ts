import { prismaClient } from '@/lib/prismaClient'
import { createBusinessLeadBatch, NoNewPlacesError } from '@/lib/leads/createBusinessLeadBatch'
import { canUseScrapeAgent } from '@/lib/leads/scrapeAgentSupervisor'
import { sanitizeAutomationRules } from '@/lib/leads/automation/rules'
import { resolveSerperApiKey } from '@/lib/leads/webResearch'
import { importLeadRows, mapSheetRows, phoneKey, websiteKey } from '@/lib/leads/import/importLeadRows'
import { parseImportColumnMapping } from '@/lib/leads/import/leadImportApps'
import { findN8nConnector, listN8nScripts, runN8nScript } from '@/lib/leads/import/n8nScripts'
import { guessColumnMapping, sampleColumns } from '@/lib/leads/import/webhookImport'
import { defaultSearchInputs, searchTypes } from '@/lib/leads/searchTypes'

/**
 * The Default search (Lead → Import): set once, it collects leads every morning. Google Maps
 * searches the business types in the area, and an n8n workflow runs too when one is picked.
 *
 * Leads gather in one batch, `perDay` at a time, until it holds `batchSize`. Then nothing more
 * comes until every lead in that batch has been checked (approved, marked Not a fit, or worked);
 * the next morning a new batch starts, which the lead list shows as its newest batch. New leads
 * go on to Research and the good ones reach To review, as before. No Next.js imports: the jobs
 * worker runs this.
 */

export type DefaultSearchCreator = {
  userId: string
  location: string
  /** Business types, as typed in Lead → Import; several are separated by commas. */
  niche: string
  defaultAgentId: string | null
  perDay: number
  batchSize: number
  n8nScriptId: string | null
}

/** A lead nobody has decided about yet. */
const UNCHECKED = { approvedAt: null, outcome: null, outboundStatus: 'NEW' as const }

export type DefaultSearchBatch = {
  id: string
  createdAt: string
  lastFilledAt: string | null
  /** Leads in the batch. */
  collected: number
  /** Of those, not checked yet. */
  unchecked: number
}

/** The batch the Default search is filling (or last filled), with how far it got. */
export async function loadDefaultSearchBatch(userId: string): Promise<DefaultSearchBatch | null> {
  const batch = await prismaClient.leadSearchBatch.findFirst({
    where: { userId, source: 'CRON' },
    orderBy: { createdAt: 'desc' },
    select: { id: true, createdAt: true, lastFilledAt: true },
  })
  if (!batch) return null
  const [collected, unchecked] = await Promise.all([
    prismaClient.callIntelLead.count({ where: { userId, searchBatchId: batch.id } }),
    prismaClient.callIntelLead.count({ where: { userId, searchBatchId: batch.id, ...UNCHECKED } }),
  ])
  return {
    id: batch.id,
    createdAt: batch.createdAt.toISOString(),
    lastFilledAt: batch.lastFilledAt?.toISOString() ?? null,
    collected,
    unchecked,
  }
}

/** Creators with a Default search set up and switched on. */
export async function listDefaultSearchCreators(): Promise<DefaultSearchCreator[]> {
  const rows = await prismaClient.callIntelSettings.findMany({
    where: { businessLocation: { not: null }, businessNiche: { not: null } },
    select: { userId: true, businessLocation: true, businessNiche: true, defaultAgentId: true, automationRules: true },
  })
  return rows.flatMap((row) => {
    const location = row.businessLocation?.trim() || ''
    const niche = row.businessNiche?.trim() || ''
    const find = sanitizeAutomationRules(row.automationRules).find
    return location && niche && find.on
      ? [{ userId: row.userId, location, niche, defaultAgentId: row.defaultAgentId, perDay: find.perDay, batchSize: find.batchSize, n8nScriptId: find.n8nScriptId }]
      : []
  })
}

export type DefaultSearchResult =
  | { status: 'skipped'; reason: 'already-ran-today' | 'waiting-for-check' | 'no-source' }
  | { status: 'done'; batchId: string; added: number; maps: number; n8n: number; scraped: number; scrapeAgent: boolean; errors: string[] }

function dayStart(now: Date): Date {
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  return start
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** One morning of the Default search for one creator. */
export async function runDefaultSearchForCreator(creator: DefaultSearchCreator, now = new Date()): Promise<DefaultSearchResult> {
  const { userId } = creator
  const today = dayStart(now)
  const latest = await loadDefaultSearchBatch(userId)
  if (latest && (new Date(latest.createdAt) >= today || (latest.lastFilledAt && new Date(latest.lastFilledAt) >= today))) {
    return { status: 'skipped', reason: 'already-ran-today' }
  }

  // The batch is full: wait until every lead in it has been checked, then start a new one.
  const full = latest !== null && latest.collected >= creator.batchSize
  if (full && latest.unchecked > 0) return { status: 'skipped', reason: 'waiting-for-check' }
  const current = latest && !full ? latest : null
  const room = Math.min(creator.perDay, creator.batchSize - (current?.collected ?? 0))

  const [apiKey, connector] = await Promise.all([
    resolveSerperApiKey(userId),
    creator.n8nScriptId ? findN8nConnector(userId) : Promise.resolve(null),
  ])
  if (!apiKey && !connector) return { status: 'skipped', reason: 'no-source' }

  const batchId =
    current?.id ??
    (
      await prismaClient.leadSearchBatch.create({
        data: { userId, location: creator.location.slice(0, 255), niche: creator.niche.slice(0, 255), source: 'CRON' },
        select: { id: true },
      })
    ).id

  const errors: string[] = []
  let maps = 0
  let scraped = 0

  // Google Maps: today's type first (one per day, in turn), then the others while there is room.
  if (apiKey) {
    const types = searchTypes(creator.niche)
    const first = Math.floor(today.getTime() / 86_400_000) % Math.max(1, types.length)
    for (let i = 0; i < types.length && maps < room; i++) {
      const type = types[(first + i) % types.length]!
      try {
        const result = await createBusinessLeadBatch({
          userId,
          location: creator.location,
          niche: type,
          apiKey,
          source: 'CRON',
          defaultAgentId: creator.defaultAgentId,
          scrape: true,
          batchSize: room - maps,
          batchId,
        })
        maps += result.count
        scraped += result.scraped
      } catch (err) {
        if (!(err instanceof NoNewPlacesError)) errors.push(`maps ${type}: ${message(err)}`)
      }
    }
  }

  // n8n: the picked workflow, with the search filled into its inputs where their names fit.
  let n8n = 0
  if (connector && creator.n8nScriptId && maps < room) {
    try {
      n8n = await importN8nLeads({ creator, connector, batchId, room: room - maps })
    } catch (err) {
      errors.push(`n8n: ${message(err)}`)
    }
  }

  const added = maps + n8n
  if (added === 0 && !current) {
    // Nothing found on a fresh batch: drop it, so the list's batch menu gets no empty batch.
    await prismaClient.leadSearchBatch.delete({ where: { id: batchId } }).catch(() => undefined)
  } else {
    await prismaClient.leadSearchBatch.update({ where: { id: batchId }, data: { lastFilledAt: now } })
  }
  return { status: 'done', batchId, added, maps, n8n, scraped, scrapeAgent: canUseScrapeAgent(), errors }
}

type N8nConnector = NonNullable<Awaited<ReturnType<typeof findN8nConnector>>>

/** Runs the picked n8n workflow and imports up to `room` leads that aren't leads yet, into the batch. */
async function importN8nLeads(input: { creator: DefaultSearchCreator; connector: N8nConnector; batchId: string; room: number }): Promise<number> {
  const { creator, connector, batchId, room } = input
  const scriptId = creator.n8nScriptId!
  const types = searchTypes(creator.niche)
  let inputs: Record<string, string> = {}
  if (scriptId.startsWith('tool:')) {
    const script = (await listN8nScripts(connector)).find((s) => s.id === scriptId)
    if (!script) throw new Error('The n8n workflow picked for the Default search is gone. Pick another on Lead → Import.')
    inputs = defaultSearchInputs(script.inputs, { niche: types[0] ?? creator.niche, location: creator.location })
  }
  const records = await runN8nScript(connector, scriptId, inputs)
  if (records.length === 0) return 0

  const headers = sampleColumns(records).map((column) => column.name)
  const source = await prismaClient.leadImportSource.findUnique({
    where: { userId_app: { userId: creator.userId, app: 'N8N' } },
    select: { mapping: true },
  })
  const saved = parseImportColumnMapping(source?.mapping)
  const mapping = Object.keys(saved).length > 0 ? saved : guessColumnMapping(headers)
  const mapped = mapSheetRows(headers, records.map((record) => headers.map((h) => record[h] ?? '')), mapping)

  // Only rows that aren't leads already, so the batch gets new people and stays within its size.
  const existing = await prismaClient.callIntelLead.findMany({
    where: { userId: creator.userId },
    select: { email: true, phone: true, website: true },
    take: 20_000,
  })
  const emails = new Set(existing.map((lead) => lead.email.toLowerCase()))
  const phones = new Set(existing.map((lead) => phoneKey(lead.phone)).filter(Boolean))
  const sites = new Set(existing.map((lead) => websiteKey(lead.website)).filter(Boolean))
  const fresh = mapped
    .filter((row) => {
      if (row.email && emails.has(row.email.trim().toLowerCase())) return false
      const phone = phoneKey(row.phone)
      if (phone && phones.has(phone)) return false
      const site = websiteKey(row.website)
      return !(site && sites.has(site))
    })
    .slice(0, room)
  if (fresh.length === 0) return 0

  const started = new Date()
  const result = await importLeadRows({
    userId: creator.userId,
    app: 'N8N',
    label: `Default search · ${types[0] ?? creator.niche} in ${creator.location}`,
    rows: fresh,
  })
  const added = await prismaClient.callIntelLead.updateMany({
    where: { userId: creator.userId, importBatchId: result.batchId, createdAt: { gte: started }, searchBatchId: null },
    data: { searchBatchId: batchId },
  })
  return added.count
}
