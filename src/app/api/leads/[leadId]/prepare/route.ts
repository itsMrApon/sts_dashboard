import { NextResponse } from 'next/server'
import { onAuthenticateUser } from '@/actions/auth'
import { prepareLeadOnOpen } from '@/actions/callIntel'
import { withRouteErrors } from '@/lib/http/routeErrors'

export const runtime = 'nodejs'
/** Research, a website scan and the fit score can each take a while. */
export const maxDuration = 180

const UUID = /^[0-9a-f-]{36}$/i

type Prepared = Awaited<ReturnType<typeof prepareLeadOnOpen>>

/**
 * Preparing a lead that is already being prepared joins that run instead of starting another
 * (reopening the lead, or React mounting twice in dev, would otherwise pay for the research twice).
 * Keyed by creator and lead, so a run is only ever joined by its owner. Per server process; the app
 * runs as one container.
 */
const running = new Map<string, Promise<Prepared>>()

function prepareOnce(userId: string, leadId: string): Promise<Prepared> {
  const key = `${userId}:${leadId}`
  const existing = running.get(key)
  if (existing) return existing
  const run = prepareLeadOnOpen(leadId).finally(() => running.delete(key))
  running.set(key, run)
  return run
}

/**
 * Opening a lead fills in what is missing (research, website scan, fit), once. A route, not a
 * server action: it can run for a minute or more, and a page runs its server actions one at a
 * time, so as an action it held up every chat opened after it ("Loading…" until it finished).
 */
export const POST = withRouteErrors(
  'api/leads/prepare',
  async function POST(_req: Request, { params }: { params: Promise<{ leadId: string }> }) {
    const auth = await onAuthenticateUser()
    if (!auth.user) return NextResponse.json({ error: 'Sign in again.' }, { status: 401 })
    const { leadId } = await params
    if (!UUID.test(leadId)) return NextResponse.json({ error: 'That lead is gone.' }, { status: 404 })
    const result = await prepareOnce(auth.user.id, leadId)
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.error === 'Lead not found' ? 404 : 400 })
    }
    return NextResponse.json({ ran: result.data?.ran ?? [], error: result.data?.error ?? null })
  },
)
