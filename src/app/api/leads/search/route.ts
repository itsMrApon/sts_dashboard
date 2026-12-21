import { NextResponse } from 'next/server'
import { onAuthenticateUser } from '@/actions/auth'
import { withRouteErrors } from '@/lib/http/routeErrors'
import { searchLeadsForPicker } from '@/lib/leads/leadPicker'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** `/lead` in a new chat: the creator's leads matching what they typed (name, company, email or phone). */
export const GET = withRouteErrors('api/leads/search', async function GET(req: Request) {
  const auth = await onAuthenticateUser()
  if (!auth.user) return NextResponse.json({ error: 'Sign in again.' }, { status: 401 })
  const query = new URL(req.url).searchParams.get('q') ?? ''
  const leads = await searchLeadsForPicker(auth.user.id, query)
  return NextResponse.json({ leads }, { headers: { 'Cache-Control': 'no-store' } })
})
