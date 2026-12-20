import { NextResponse } from 'next/server'
import { onAuthenticateUser } from '@/actions/auth'
import { importLeadCallNotes, refreshLeadResearch, refreshLeadWebsiteScrape, runLeadPlaybookScore } from '@/actions/callIntel'
import { CALL_NOTES_MAX } from '@/lib/leads/importedCall'
import type { ToolPart } from '@/lib/messages/toolParts'
import { readJsonObject, withRouteErrors } from '@/lib/http/routeErrors'
import { checkRateLimit } from '@/lib/embed/rateLimit'
import { ensureLeadNotesChat, loadThread, saveAssistantTurn } from '@/lib/messages/inbox'
import { runLeadChat, type BackgroundKind } from '@/lib/leads/leadChat/runLeadChat'

/** A rescan of their website can take a while. */
export const maxDuration = 120

type Body = { message?: unknown; history?: unknown; ask?: unknown }

/** Longer than this is notes pasted from a call (a Yogurt or Fathom export, typed notes): saved as a call first. */
const CALL_NOTES_FROM = 1500
/** How much of pasted call notes the AI reads in the same turn (all of it is saved as the call). */
const NOTES_FOR_AI = 12_000
const UUID = /^[0-9a-f-]{36}$/i

/** A lead's own AI chat in Messages: one turn, saved in their chat. Thin handler; lib/leads/leadChat does the work. */
export const POST = withRouteErrors('api/leads/chat', async function POST(req: Request, { params }: { params: Promise<{ leadId: string }> }) {
  const auth = await onAuthenticateUser()
  if (!auth.user) return NextResponse.json({ error: 'Sign in again.' }, { status: 401 })
  const userId = auth.user.id
  const { leadId } = await params
  if (!UUID.test(leadId)) return NextResponse.json({ error: 'That lead is gone.' }, { status: 404 })

  const body = await readJsonObject<Body>(req)
  // Bangla and every other script stay exactly as typed.
  const message = typeof body?.message === 'string' ? body.message.trim() : ''
  if (!message) return NextResponse.json({ error: 'Type something first.' }, { status: 400 })
  if (message.length > CALL_NOTES_MAX) return NextResponse.json({ error: 'That is too long. Paste the summary rather than the full recording.' }, { status: 400 })
  if (!(await checkRateLimit(`lead-chat:${userId}`, 30, 60_000)).ok) {
    return NextResponse.json({ error: 'Too many messages at once. Wait a minute.' }, { status: 429 })
  }

  const threadId = await ensureLeadNotesChat(userId, leadId)
  if (!threadId) return NextResponse.json({ error: 'That lead is gone.' }, { status: 404 })

  const history = Array.isArray(body?.history)
    ? body.history.flatMap((turn) => {
        const role = (turn as { role?: unknown })?.role
        const content = (turn as { content?: unknown })?.content
        return (role === 'user' || role === 'assistant') && typeof content === 'string' ? [{ role: role as 'user' | 'assistant', content }] : []
      })
    : []

  const refreshBackground = async (what: BackgroundKind) => {
    const result = what === 'research' ? await refreshLeadResearch(leadId) : what === 'website' ? await refreshLeadWebsiteScrape(leadId) : await runLeadPlaybookScore(leadId)
    return { ok: result.ok, error: result.ok ? undefined : result.error }
  }
  // Notes pasted from a call become a call on the lead (as Import call notes did), then the AI
  // pulls out what is worth saving.
  let turn = message
  let ask = typeof body?.ask === 'string' && body.ask.trim() ? body.ask : message
  const imported: ToolPart[] = []
  if (message.length > CALL_NOTES_FROM) {
    const started = Date.now()
    const saved = await importLeadCallNotes({ leadId, text: message })
    imported.push({
      id: crypto.randomUUID(),
      name: 'save_call_notes',
      title: 'Saved as a call',
      app: 'STS',
      state: saved.ok ? 'output-available' : 'output-error',
      input: { characters: message.length },
      ...(saved.ok ? { output: 'Saved as a call on this lead.' } : { errorText: saved.error }),
      durationMs: Date.now() - started,
    })
    turn = [
      saved.ok ? 'I pasted notes from a call with them. They are saved as a call on the lead.' : 'I pasted notes from a call with them (they could not be saved as a call).',
      'Save any details worth keeping (email, phone, address, the person and their role, needs, a callback) with save_lead_details, then give me the two or three points that matter most.',
      '',
      message.slice(0, NOTES_FOR_AI),
    ].join('\n')
    ask = `${message.slice(0, 600).trim()}…\n\n(call notes, ${message.length.toLocaleString('en-US')} characters)`
  }
  const result = await runLeadChat({ userId, leadId, message: turn, history, refreshBackground })
  await saveAssistantTurn(
    userId,
    threadId,
    result.ok ? { ask, reply: result.text, tools: [...imported, ...result.tools] } : { ask, reply: result.error, tools: imported },
  )
  const thread = await loadThread(userId, threadId)
  return NextResponse.json({ thread, ok: result.ok })
})
