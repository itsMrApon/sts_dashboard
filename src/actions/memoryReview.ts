'use server'

import { onAuthenticateUser } from '@/actions/auth'
import { openMemoryReview } from '@/lib/brain/memory/memoryReviewChat'

/** Opens "What your AI learned" in Messages: the chat, with the next waiting memory asked. */
export async function openMemoryReviewAction(): Promise<{ ok: true; data: { threadId: string } } | { ok: false; error: string }> {
  const auth = await onAuthenticateUser()
  if (!auth.user) return { ok: false, error: 'Sign in again.' }
  try {
    return { ok: true, data: { threadId: await openMemoryReview(auth.user.id) } }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Could not open it. Try again.' }
  }
}
