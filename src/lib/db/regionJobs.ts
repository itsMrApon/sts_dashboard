import { clientForRegion, configuredRegions, HOME_REGION } from '@/lib/db/regionClients'
import { regionOfUser, runInRegion } from '@/lib/db/regionContext'
import type { Region } from '@/lib/region/regions'

/** How background jobs reach the right database (src/inngest/functions.ts). */

/**
 * The regions with at least one account. An empty one is skipped, so its free database can sleep
 * instead of being woken every 15 minutes for nothing.
 */
async function regionsInUse(): Promise<Region[]> {
  const regions = configuredRegions()
  if (regions.length === 1) return regions
  const rows = await clientForRegion(HOME_REGION).user.findMany({
    where: { dataRegion: { in: regions } },
    distinct: ['dataRegion'],
    select: { dataRegion: true },
  })
  const used = new Set(rows.map((row) => row.dataRegion))
  return regions.filter((region) => region === HOME_REGION || used.has(region))
}

type RegionRuns<T> = { done: { region: Region; value: T }[]; failed: { region: Region; reason: unknown }[] }

async function runEverywhere<T>(job: () => Promise<T>): Promise<RegionRuns<T>> {
  const runs: RegionRuns<T> = { done: [], failed: [] }
  await Promise.all(
    (await regionsInUse()).map((region) =>
      runInRegion(region, job).then(
        (value) => runs.done.push({ region, value }),
        (reason: unknown) => {
          console.error(`[jobs] failed in region ${region}`, reason)
          runs.failed.push({ region, reason })
        },
      ),
    ),
  )
  return runs
}

const failure = (failed: RegionRuns<unknown>['failed']) =>
  new Error(`Job failed in: ${failed.map((item) => item.region).join(', ')}`, { cause: failed[0]!.reason })

/**
 * Runs a job once in each region and returns each region's result. One region failing does not stop
 * the others; it is thrown at the end so Inngest records and retries it (these jobs claim what they
 * send, so a retry does not send it twice).
 */
export async function inEveryRegion<T>(job: () => Promise<T>): Promise<Partial<Record<Region, T>>> {
  const { done, failed } = await runEverywhere(job)
  if (failed.length > 0) throw failure(failed)
  return Object.fromEntries(done.map(({ region, value }) => [region, value])) as Partial<Record<Region, T>>
}

/**
 * The rows of every region that answered, each with its region. A region that is down is logged and
 * skipped: its work waits for the next run, instead of losing what the others already claimed.
 */
export async function listFromEveryRegion<T>(list: () => Promise<T[]>): Promise<{ region: Region; item: T }[]> {
  const { done, failed } = await runEverywhere(list)
  if (done.length === 0) throw failure(failed)
  return done.flatMap(({ region, value }) => value.map((item) => ({ region, item })))
}

/** One creator's job, in the database that holds their account. */
export async function inRegionOfUser<T>(userId: string, job: () => Promise<T>): Promise<T> {
  return runInRegion(await regionOfUser(userId), job)
}
