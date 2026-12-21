'use server'

import { onAuthenticateUser } from '@/actions/auth'
import { isBotFace, type BotFace } from '@/lib/sts/botFace'
import { setBotFace } from '@/lib/sts/botFaceStore'

/** Picks the face of the creator's @sts bot (onboarding, Messages → New chat). */
export async function setBotFaceAction(face: BotFace): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isBotFace(face)) return { ok: false, error: 'Pick one of the three faces.' }
  const auth = await onAuthenticateUser()
  if (!auth.user) return { ok: false, error: 'Sign in again.' }
  try {
    await setBotFace(auth.user.id, face)
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Could not save the face.' }
  }
}
