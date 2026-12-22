import { PrismaClient } from '@prisma/client'
import { isDevPerfEnabled } from '@/lib/dev/perf'
import type { Region } from '@/lib/region/regions'

/**
 * One database per region, same tables in each. A creator's whole account lives in one of them,
 * picked at onboarding and never moved. The US database is also the directory: every sign-in has a
 * User row there, whose `dataRegion` names the database that holds the account.
 *
 * Europe and Asia are optional: without their address the app runs on the US database alone.
 */

export const HOME_REGION: Region = 'us'

const REGION_URL_ENV: Record<Region, string> = {
  us: 'DATABASE_URL',
  eu: 'DATABASE_URL_EU',
  asia: 'DATABASE_URL_ASIA',
}

/**
 * Bump when Prisma model accessors change (e.g. Business → PublishProfile)
 * so the Next.js HMR singleton does not keep a stale client without the new delegates.
 */
const PRISMA_CLIENT_GENERATION = 'regions-v1'

type ClientCache = { generation: string; clients: Partial<Record<Region, PrismaClient>> }

/**
 * On globalThis in production too: Next can load this module more than once in a process, and each
 * copy would open its own connections.
 */
const globalCache = globalThis as typeof globalThis & { stsRegionClients?: ClientCache }

function clientCache(): ClientCache {
  const cached = globalCache.stsRegionClients
  if (cached?.generation === PRISMA_CLIENT_GENERATION) return cached
  for (const client of Object.values(cached?.clients ?? {})) void client.$disconnect().catch(() => undefined)
  return (globalCache.stsRegionClients = { generation: PRISMA_CLIENT_GENERATION, clients: {} })
}

export function isRegionConfigured(region: Region): boolean {
  return region === HOME_REGION || Boolean(process.env[REGION_URL_ENV[region]]?.trim())
}

/** The regions that have a database, the US first. */
export function configuredRegions(): Region[] {
  return (Object.keys(REGION_URL_ENV) as Region[]).filter(isRegionConfigured)
}

/** Throws for a region without a database: an account must never fall back to another region's data. */
export function clientForRegion(region: Region): PrismaClient {
  const { clients } = clientCache()
  const existing = clients[region]
  if (existing) return existing
  if (!isRegionConfigured(region)) throw new Error(`No database for region "${region}": set ${REGION_URL_ENV[region]}`)
  const log = isDevPerfEnabled ? [{ emit: 'event' as const, level: 'query' as const }] : []
  const client =
    region === HOME_REGION
      ? new PrismaClient({ log })
      : new PrismaClient({ log, datasourceUrl: process.env[REGION_URL_ENV[region]]!.trim() })
  clients[region] = client
  return client
}
