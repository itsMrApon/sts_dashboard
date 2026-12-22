import type { PrismaClient } from '@prisma/client'
import { clientForRegion, configuredRegions } from '@/lib/db/regionClients'
import { overrideRegion, regionOfUser, setRequestRegion } from '@/lib/db/regionContext'
import type { Region } from '@/lib/region/regions'
import { isUuid } from '@/lib/uuid'

/**
 * Public requests have no signed-in creator, only something the visitor opened: a project's slug,
 * a room, a private link, a webhook address. These find the region that holds it and make the rest
 * of the request work there. Every key here is unique across regions (random or a UUID).
 */

const LOOKUPS = {
  project: (db: PrismaClient, slug: string): Promise<unknown> => db.webinar.findFirst({ where: { slug }, select: { id: true } }),
  projectId: (db: PrismaClient, id: string): Promise<unknown> => db.webinar.findUnique({ where: { id }, select: { id: true } }),
  /** An AI's room, or a chat room whose AI was deleted. */
  room: async (db: PrismaClient, roomName: string): Promise<unknown> =>
    (await db.liveKitAgent.findUnique({ where: { roomName }, select: { id: true } })) ??
    (await db.roomEmbedConfig.findUnique({ where: { roomName }, select: { id: true } })) ??
    db.messageChannel.findFirst({ where: { roomName }, select: { id: true } }),
  workspaceId: (db: PrismaClient, id: string): Promise<unknown> => db.workspace.findUnique({ where: { id }, select: { id: true } }),
  siteKeyHash: (db: PrismaClient, siteKeyHash: string): Promise<unknown> => db.roomEmbedConfig.findUnique({ where: { siteKeyHash }, select: { id: true } }),
  wizard: (db: PrismaClient, slug: string): Promise<unknown> => db.voiceWizard.findUnique({ where: { slug }, select: { id: true } }),
  reviewToken: (db: PrismaClient, token: string): Promise<unknown> => db.review.findUnique({ where: { token }, select: { id: true } }),
  leadLinkToken: (db: PrismaClient, token: string): Promise<unknown> => db.leadProjectLink.findUnique({ where: { token }, select: { id: true } }),
  whatsAppTokenHash: (db: PrismaClient, hash: string): Promise<unknown> => db.whatsAppConnection.findUnique({ where: { webhookTokenHash: hash }, select: { id: true } }),
  emailTokenHash: (db: PrismaClient, hash: string): Promise<unknown> => db.emailConnection.findUnique({ where: { inboundTokenHash: hash }, select: { id: true } }),
  leadImportTokenHash: (db: PrismaClient, hash: string): Promise<unknown> => db.leadImportSource.findUnique({ where: { webhookTokenHash: hash }, select: { id: true } }),
  telegramSecret: (db: PrismaClient, webhookSecret: string): Promise<unknown> => db.telegramConnection.findFirst({ where: { webhookSecret }, select: { userId: true } }),
  cliTokenHash: (db: PrismaClient, tokenHash: string): Promise<unknown> => db.cliToken.findUnique({ where: { tokenHash }, select: { id: true } }),
  orderId: (db: PrismaClient, id: string): Promise<unknown> => db.order.findUnique({ where: { id }, select: { id: true } }),
  orderSubscription: (db: PrismaClient, id: string): Promise<unknown> => db.order.findFirst({ where: { stripeSubscriptionId: id }, select: { id: true } }),
  orderPaymentIntent: (db: PrismaClient, id: string): Promise<unknown> => db.order.findFirst({ where: { stripePaymentIntentId: id }, select: { id: true } }),
  orderInvoice: (db: PrismaClient, id: string): Promise<unknown> => db.order.findFirst({ where: { stripeInvoiceId: id }, select: { id: true } }),
  stripeCustomer: (db: PrismaClient, id: string): Promise<unknown> => db.user.findFirst({ where: { stripeCustomerId: id }, select: { id: true } }),
} as const

export type RegionLookupKind = keyof typeof LOOKUPS

/** Postgres refuses a malformed UUID with an error; from a public address it just means "not found". */
const UUID_KINDS = new Set<RegionLookupKind>(['projectId', 'workspaceId', 'orderId'])

/** Keys already found. Accounts never move, so a found key stays true. */
const MAX_REMEMBERED_KEYS = 20_000
const globalCache = globalThis as typeof globalThis & { stsRegionByKey?: Map<string, Region> }
const regionByKey = (globalCache.stsRegionByKey ??= new Map())

/**
 * Asks every region at once and answers with the first that has it, so a visitor near one database
 * never waits for a far one. "Not found" needs an answer from all of them: with one down it throws,
 * rather than telling a buyer their link does not exist.
 */
async function firstRegionWith(find: (db: PrismaClient) => Promise<unknown>): Promise<Region | null> {
  const regions = configuredRegions()
  return new Promise((resolve, reject) => {
    let waiting = regions.length
    let failure: unknown
    for (const region of regions) {
      Promise.resolve()
        .then(() => find(clientForRegion(region)))
        .then(
          (found) => {
            if (found) resolve(region)
          },
          (error: unknown) => {
            failure = error ?? new Error(`Region ${region} did not answer`)
          },
        )
        .finally(() => {
          waiting -= 1
          if (waiting > 0) return
          if (failure) reject(failure)
          else resolve(null)
        })
    }
  })
}

/** The region holding this key, or null when no region has it. */
export async function findRegionOf(kind: RegionLookupKind, key: string): Promise<Region | null> {
  if (UUID_KINDS.has(kind) && !isUuid(key)) return null
  const cacheKey = `${kind}:${key}`
  const remembered = regionByKey.get(cacheKey)
  if (remembered) return remembered
  const region = await firstRegionWith((db) => LOOKUPS[kind](db, key))
  if (region) {
    if (regionByKey.size >= MAX_REMEMBERED_KEYS) regionByKey.clear()
    regionByKey.set(cacheKey, region)
  }
  return region
}

/** A job already chose its region, and one database needs no lookup: today's path, no extra query. */
const regionIsSettled = () => configuredRegions().length === 1 || Boolean(overrideRegion())

/**
 * Call before the first query of a public request. Returns false when no region has the key; the
 * caller's own query then finds nothing and answers "not found" as before.
 */
export async function enterRegionOf(kind: RegionLookupKind, key: string | null | undefined): Promise<boolean> {
  if (regionIsSettled()) return true
  if (!key) return false
  const region = await findRegionOf(kind, key)
  if (region) setRequestRegion(region)
  return region !== null
}

/** For webhooks and callbacks that name the creator by user id. */
export async function enterRegionOfUser(userId: string): Promise<void> {
  if (regionIsSettled()) return
  setRequestRegion(await regionOfUser(userId))
}

/** Runs a read in every region and joins the rows (e.g. "is this website connected anywhere?"). */
export async function findInEveryRegion<T>(read: (db: PrismaClient) => Promise<T[]>): Promise<T[]> {
  return (await Promise.all(configuredRegions().map((region) => read(clientForRegion(region))))).flat()
}

/** True as soon as one region says yes. */
export async function existsInAnyRegion(find: (db: PrismaClient) => Promise<unknown>): Promise<boolean> {
  return (await firstRegionWith(find)) !== null
}

