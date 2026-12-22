import 'server-only'
import { findInEveryRegion } from '@/lib/db/regionLookup'
import { isLocalhostOrigin } from './origin'

/** The same site under http/https and with or without `www.`: one website, one owner. */
function sameSiteVariants(origin: string): string[] {
  try {
    const url = new URL(origin)
    const bare = url.hostname.replace(/^www\./iu, '')
    const port = url.port ? `:${url.port}` : ''
    return ['http', 'https'].flatMap((protocol) => [`${protocol}://${bare}${port}`, `${protocol}://www.${bare}${port}`])
  } catch {
    return [origin]
  }
}

/**
 * The live websites in `origins` that another creator has already connected. A website belongs to
 * one creator: allowing it on a second account would let that account's assistants, keys and
 * settings answer on someone else's site. Localhost is shared by every developer, so it is skipped.
 */
export async function findOriginsClaimedElsewhere(roomName: string, origins: string[]): Promise<string[]> {
  const live = origins.filter((origin) => !isLocalhostOrigin(origin))
  if (live.length === 0) return []
  const variants = [...new Set(live.flatMap(sameSiteVariants))]
  const others = await findInEveryRegion((db) =>
    db.roomEmbedConfig.findMany({
      where: { roomName: { not: roomName }, allowedOrigins: { hasSome: variants } },
      select: { allowedOrigins: true },
    }),
  )
  if (others.length === 0) return []
  const taken = new Set(others.flatMap((config) => config.allowedOrigins))
  return live.filter((origin) => sameSiteVariants(origin).some((variant) => taken.has(variant)))
}

export function claimedElsewhereMessage(origins: string[]): string {
  const sites = origins.map((origin) => origin.replace(/^https?:\/\//u, '')).join(', ')
  return `${sites} is already connected to another sts-ai account. Use your own website, or remove it from that account first.`
}
