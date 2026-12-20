'use server'

import { revalidatePath } from 'next/cache'
import { onAuthenticateUser } from '@/actions/auth'
import { prismaClient } from '@/lib/prismaClient'
import { isMorningSummaryVia } from '@/lib/jobs/morningSummaryVia'

/** Lead → Automation: send the morning summary by email, Telegram, or not at all. */
export async function saveMorningSummaryAction(input: { via: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await onAuthenticateUser()
  if (!auth.user) return { ok: false, error: 'Sign in again.' }
  if (!isMorningSummaryVia(input?.via)) return { ok: false, error: 'Pick email, Telegram or off.' }
  const userId = auth.user.id
  await prismaClient.callIntelSettings.upsert({
    where: { userId },
    create: { userId, morningSummary: input.via },
    update: { morningSummary: input.via },
  })
  revalidatePath('/lead/automation')
  return { ok: true }
}
