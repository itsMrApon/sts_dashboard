import { after, NextResponse } from 'next/server'
import { answerDueEmail, EMAIL_REPLY_DELAY_MS, findInboundConnection, handleInboundEmail, verifySvixSignature } from '@/lib/email/inboundEmail'

export const runtime = 'nodejs'

type RouteContext = { params: Promise<{ token: string }> }

/**
 * Resend → sts-ai when someone emails a creator's receiving domain (Integrations → Email shows
 * this address). Checks the signature, answers 200 at once, then stores the email and, for a
 * project attendee, has the project's AI answer about two minutes later. If the server restarts
 * in between, the 15-minute job answers it instead.
 */
export async function POST(req: Request, routeContext: RouteContext) {
  const { token } = await routeContext.params
  const connection = await findInboundConnection(token)
  if (!connection) return NextResponse.json({ error: 'Unknown webhook' }, { status: 404 })

  const rawBody = await req.text()
  if (!verifySvixSignature(rawBody, req.headers, connection.secret)) {
    return NextResponse.json({ error: 'Bad signature' }, { status: 401 })
  }
  let body: { type?: string; data?: { email_id?: string; from?: string; subject?: string } }
  try {
    body = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'Bad JSON' }, { status: 400 })
  }
  if (body.type !== 'email.received' || !body.data) return NextResponse.json({ ok: true, ignored: body.type ?? null })

  const data = body.data
  after(async () => {
    try {
      const waiting = await handleInboundEmail(connection, data)
      if (!waiting) return
      await new Promise((resolve) => setTimeout(resolve, EMAIL_REPLY_DELAY_MS + 1000))
      await answerDueEmail(waiting)
    } catch (error) {
      console.error('[email-in] failed', error)
    }
  })
  return NextResponse.json({ ok: true })
}
