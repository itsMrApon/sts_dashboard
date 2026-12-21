import { NextResponse } from 'next/server'
import { onAuthenticateUser } from '@/actions/auth'
import { withRouteErrors } from '@/lib/http/routeErrors'
import { inboxDataFor } from '@/lib/messages/inboxData'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * The Messages list. A GET route, not a server action: the panel polls it, and a page's server
 * actions run one at a time, so a poll would queue behind (and in front of) every click.
 */
export const GET = withRouteErrors('api/messages/threads', async function GET() {
  const auth = await onAuthenticateUser()
  if (!auth.user) return NextResponse.json({ error: 'Sign in again.' }, { status: 401 })
  return NextResponse.json(await inboxDataFor(auth.user.id), { headers: { 'Cache-Control': 'no-store' } })
})
