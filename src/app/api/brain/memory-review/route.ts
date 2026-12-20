import { NextResponse } from 'next/server'
import { onAuthenticateUser } from '@/actions/auth'
import { readJsonObject, withRouteErrors } from '@/lib/http/routeErrors'
import { answerMemoryReview, openMemoryReview } from '@/lib/brain/memory/memoryReviewChat'
import { loadThread } from '@/lib/messages/inbox'

type Body = { message?: unknown }

const MESSAGE_MAX = 2000

/** "What your AI learned" in Messages: the creator's answer about the memory being asked. Thin handler. */
export const POST = withRouteErrors('api/brain/memory-review', async function POST(req: Request) {
  const auth = await onAuthenticateUser()
  if (!auth.user) return NextResponse.json({ error: 'Sign in again.' }, { status: 401 })
  const body = await readJsonObject<Body>(req)
  // Bangla stays as typed.
  const message = typeof body?.message === 'string' ? body.message.trim() : ''
  if (!message) return NextResponse.json({ error: 'Type keep, drop, or the right version.' }, { status: 400 })
  if (message.length > MESSAGE_MAX) return NextResponse.json({ error: 'Keep it shorter than 2000 characters.' }, { status: 400 })
  const threadId = await openMemoryReview(auth.user.id)
  const result = await answerMemoryReview(auth.user.id, threadId, message)
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 })
  return NextResponse.json({ thread: await loadThread(auth.user.id, threadId) })
})
