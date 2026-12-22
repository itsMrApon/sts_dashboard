import 'server-only'
import { clientForRegion, configuredRegions, HOME_REGION } from '@/lib/db/regionClients'
import { forgetViewerRegion } from '@/lib/db/regionContext'
import { homeDb } from '@/lib/prismaClient'
import { readRegion, type Region } from '@/lib/region/regions'

/** The region this account lives in; null until the creator picks one at onboarding. */
export async function getAccountRegion(userId: string): Promise<Region | null> {
  const row = await homeDb.user.findUnique({ where: { id: userId }, select: { dataRegion: true } })
  return readRegion(row?.dataRegion)
}

/**
 * Onboarding's first step: fixes which database holds this account. Nothing but the sign-in row
 * exists before this, so nothing has to move: the row is copied (same id) and everything the
 * creator makes from here on is written in their region. The first pick wins; returns the region
 * the account ended up in.
 */
export async function chooseAccountRegion(userId: string, region: Region): Promise<Region> {
  if (!configuredRegions().includes(region)) throw new Error(`Region ${region} has no database`)
  const user = await homeDb.user.findUniqueOrThrow({
    where: { id: userId },
    select: { id: true, clerkId: true, email: true, name: true, profileImage: true, createdAt: true, dataRegion: true, workspace: { select: { id: true } } },
  })
  const chosen = readRegion(user.dataRegion)
  if (chosen) return chosen
  // A business made before regions existed is in the US database, and accounts do not move.
  const target = user.workspace ? HOME_REGION : region

  if (target !== HOME_REGION) {
    const { id, clerkId, email, name, profileImage, createdAt } = user
    const row = { id, clerkId, email, name, profileImage, createdAt, dataRegion: target }
    // Before the directory points there, so a crash in between just means picking again.
    await clientForRegion(target).user.upsert({ where: { id: user.id }, create: row, update: row })
  }
  // Two clicks at once: only one can set it.
  await homeDb.user.updateMany({ where: { id: userId, dataRegion: null }, data: { dataRegion: target } })
  forgetViewerRegion()
  return (await getAccountRegion(userId)) ?? target
}
