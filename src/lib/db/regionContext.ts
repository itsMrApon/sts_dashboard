import { AsyncLocalStorage } from 'node:async_hooks'
import { workAsyncStorage } from 'next/dist/server/app-render/work-async-storage.external'
import { clientForRegion, configuredRegions, HOME_REGION } from '@/lib/db/regionClients'
import { readRegion, type Region } from '@/lib/region/regions'

/**
 * Which region's database the running code uses. In order:
 *  1. runInRegion(): background jobs.
 *  2. The region of the thing a public request is about (a slug, room or token), set by regionLookup.
 *  3. The signed-in creator's own region.
 *  4. The US database (nobody signed in, or a script).
 */

type RequestRegion = { subject?: Region; viewer?: Region; viewerLookup?: Promise<Region> }

/** Shared by every copy of this module Next loads in the process. */
type RegionState = {
  override: AsyncLocalStorage<Region>
  requests: WeakMap<object, RequestRegion>
  regionByAccount: Map<string, Region>
}
const globalState = globalThis as typeof globalThis & { stsRegionState?: RegionState }
const state: RegionState = (globalState.stsRegionState ??= {
  override: new AsyncLocalStorage<Region>(),
  requests: new WeakMap(),
  regionByAccount: new Map(),
})

/** What Next keeps per request (the same object through the page, its actions and after()). */
function currentRequest(): RequestRegion | null {
  const store = workAsyncStorage.getStore()
  if (!store) return null
  let request = state.requests.get(store)
  if (!request) state.requests.set(store, (request = {}))
  return request
}

export function runInRegion<T>(region: Region, task: () => Promise<T>): Promise<T> {
  // Awaited inside: a Prisma query only starts when awaited, and must start in this region.
  return state.override.run(region, async () => await task())
}

/** The region runInRegion() set, if this code runs inside one. */
export function overrideRegion(): Region | undefined {
  return state.override.getStore()
}

/** The rest of this request works in `region`: the owner of what the visitor opened lives there. */
export function setRequestRegion(region: Region): void {
  const request = currentRequest()
  if (!request) throw new Error('setRequestRegion() outside a request: use runInRegion()')
  request.subject = region
}

/** The region when it is already known; undefined when the signed-in creator must be looked up. */
export function knownRegion(): Region | undefined {
  if (configuredRegions().length === 1) return HOME_REGION
  const override = state.override.getStore()
  if (override) return override
  const request = currentRequest()
  return request ? (request.subject ?? request.viewer) : HOME_REGION
}

export async function currentRegion(): Promise<Region> {
  return knownRegion() ?? viewerRegion()
}

const MAX_CACHED_ACCOUNTS = 20_000

/** `key` is a unique User field. A region is remembered only once it is chosen, since it never changes after that. */
async function accountRegion(where: { id: string } | { clerkId: string }): Promise<Region> {
  if (configuredRegions().length === 1) return HOME_REGION
  const cacheKey = JSON.stringify(where)
  const cached = state.regionByAccount.get(cacheKey)
  if (cached) return cached
  const row = await clientForRegion(HOME_REGION).user.findUnique({ where, select: { dataRegion: true } })
  const region = readRegion(row?.dataRegion)
  if (!region) return HOME_REGION
  if (state.regionByAccount.size >= MAX_CACHED_ACCOUNTS) state.regionByAccount.clear()
  state.regionByAccount.set(cacheKey, region)
  return region
}

/** The region that holds this creator's account. */
export function regionOfUser(userId: string): Promise<Region> {
  return accountRegion({ id: userId })
}

async function lookUpViewerRegion(): Promise<Region> {
  const { auth } = await import('@clerk/nextjs/server')
  const { userId: clerkId } = await auth()
  return clerkId ? accountRegion({ clerkId }) : HOME_REGION
}

/** The signed-in creator's own region (the US when nobody is signed in), whatever the request is about. */
export async function viewerRegion(): Promise<Region> {
  if (configuredRegions().length === 1) return HOME_REGION
  const request = currentRequest()
  if (!request) return HOME_REGION
  if (request.viewer) return request.viewer
  request.viewerLookup ??= lookUpViewerRegion()
  try {
    return (request.viewer = await request.viewerLookup)
  } catch (error) {
    request.viewerLookup = undefined
    throw error
  }
}

/** After the creator picks a region, the rest of the same request must use it. */
export function forgetViewerRegion(): void {
  const request = currentRequest()
  if (!request) return
  request.viewer = undefined
  request.viewerLookup = undefined
}
