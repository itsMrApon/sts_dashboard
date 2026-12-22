'use server'

import { revalidatePath } from 'next/cache'
import { onAuthenticateUser } from '@/actions/auth'
import { chooseAccountRegion } from '@/lib/db/accountRegion'
import { isRegionConfigured } from '@/lib/db/regionClients'
import { prismaClient } from '@/lib/prismaClient'
import { isRegion, type Region } from '@/lib/region/regions'

type ActionResult = { ok: true } | { ok: false; error: string }

/**
 * Onboarding's first step: where the account's data is stored and its customers are. Fixed once set,
 * so picking again returns ok only for the same region.
 */
export async function chooseMyRegion(region: Region): Promise<ActionResult> {
  if (!isRegion(region)) return { ok: false, error: 'Pick a region' }
  if (!isRegionConfigured(region)) return { ok: false, error: 'That region is not open yet. Pick another one.' }
  const auth = await onAuthenticateUser()
  if (!auth.user) return { ok: false, error: 'Please sign in again' }
  try {
    const saved = await chooseAccountRegion(auth.user.id, region)
    if (saved !== region) return { ok: false, error: 'Your region is already set and cannot be changed. Reload the page.' }
  } catch (error) {
    console.error('[chooseMyRegion]', error)
    return { ok: false, error: 'Could not save your region. Please try again.' }
  }
  return { ok: true }
}

/**
 * For accounts made before onboarding asked: where their customers are, once. It decides how phone
 * numbers are read; their data stays where it is.
 */
export async function setBusinessRegion(region: Region): Promise<ActionResult> {
  if (!isRegion(region)) return { ok: false, error: 'Pick a region' }
  const auth = await onAuthenticateUser()
  if (!auth.user) return { ok: false, error: 'Please sign in again' }
  const saved = await prismaClient.workspace.updateMany({ where: { userId: auth.user.id, region: null }, data: { region } })
  if (saved.count === 0) return { ok: false, error: 'Your region is already set' }
  revalidatePath('/services', 'layout')
  return { ok: true }
}
