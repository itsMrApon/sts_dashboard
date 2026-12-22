'use server'

import { revalidatePath } from 'next/cache'
import { onAuthenticateUser } from '@/actions/auth'
import { prismaClient } from '@/lib/prismaClient'
import { isRegion, type Region } from '@/lib/region/regions'

type ActionResult = { ok: true } | { ok: false; error: string }

/** Where most of the business's customers are: one per account, for its website and its projects. */
export async function setBusinessRegion(region: Region): Promise<ActionResult> {
  if (!isRegion(region)) return { ok: false, error: 'Pick a region' }
  const auth = await onAuthenticateUser()
  if (!auth.user) return { ok: false, error: 'Please sign in again' }
  const saved = await prismaClient.workspace.updateMany({ where: { userId: auth.user.id }, data: { region } })
  if (saved.count === 0) return { ok: false, error: 'Create your business first' }
  revalidatePath('/services', 'layout')
  return { ok: true }
}
