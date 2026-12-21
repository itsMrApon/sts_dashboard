import { NextResponse } from 'next/server'
import { onAuthenticateUser } from '@/actions/auth'
import { withRouteErrors } from '@/lib/http/routeErrors'
import { openThread } from '@/lib/messages/inbox'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * One conversation as Messages opens it (a lead's whole thread for one of their chats). A GET
 * route so opening and refreshing a chat run alongside other requests instead of in the page's
 * one-at-a-time server-action queue.
 */
export const GET = withRouteErrors(
  'api/messages/thread',
  async function GET(_req: Request, { params }: { params: Promise<{ threadId: string }> }) {
    const auth = await onAuthenticateUser()
    if (!auth.user) return NextResponse.json({ error: 'Sign in again.' }, { status: 401 })
    const { threadId } = await params
    const thread = await openThread(auth.user.id, threadId)
    if (!thread) return NextResponse.json({ error: 'That conversation is gone.' }, { status: 404 })
    return NextResponse.json({ thread }, { headers: { 'Cache-Control': 'no-store' } })
  },
)
