import { NextResponse } from 'next/server'
import { onAuthenticateUser } from '@/actions/auth'
import { readJsonObject, withRouteErrors } from '@/lib/http/routeErrors'
import { runOperator } from '@/lib/operator/runOperator'
import { loadThread, saveAssistantTurn } from '@/lib/messages/inbox'

/** A job can read several conversations and write several drafts. */
export const maxDuration = 120

/** `threadId` + `ask`: the Messages chat this turn belongs to; the turn is saved there with its tool cards. */
type Body = { message?: unknown; history?: unknown; timezone?: unknown; threadId?: unknown; ask?: unknown }

const MESSAGE_MAX = 4000

/** /ai in Messages: one job for the owner's business. Thin handler; the work is in lib/operator. */
export const POST = withRouteErrors('api/ai/operator', async function POST(req: Request) {
  const auth = await onAuthenticateUser()
  if (!auth.user) return NextResponse.json({ error: 'Sign in again.' }, { status: 401 })

  const body = await readJsonObject<Body>(req)
  // Bangla and every other script stay exactly as typed.
  const message = typeof body?.message === 'string' ? body.message.trim() : ''
  if (!message) return NextResponse.json({ error: 'Say what you want done.' }, { status: 400 })
  if (message.length > MESSAGE_MAX) return NextResponse.json({ error: 'That is too long. Keep a job under 4000 characters.' }, { status: 400 })

  const history = Array.isArray(body?.history)
    ? body.history.flatMap((turn) => {
        const role = (turn as { role?: unknown })?.role
        const content = (turn as { content?: unknown })?.content
        return (role === 'user' || role === 'assistant') && typeof content === 'string' ? [{ role: role as 'user' | 'assistant', content }] : []
      })
    : []

  // The browser's zone, for "every day at 8"; runOperator falls back to UTC when it is not a real one.
  const timezone = typeof body?.timezone === 'string' ? body.timezone.slice(0, 64) : undefined
  const result = await runOperator({ userId: auth.user.id, message, history, timezone })
  const threadId = typeof body?.threadId === 'string' ? body.threadId : ''
  if (threadId) {
    // Saved here, not by the browser: an Allow later runs exactly the request saved with the turn.
    const ask = typeof body?.ask === 'string' ? body.ask : message
    await saveAssistantTurn(
      auth.user.id,
      threadId,
      result.ok ? { ask, reply: result.text, tools: result.tools, ui: result.ui } : { ask, reply: result.error },
    )
    const thread = await loadThread(auth.user.id, threadId)
    return NextResponse.json({ thread, ok: result.ok })
  }
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 502 })
  return NextResponse.json({ reply: result.reply, actions: result.actions })
})
