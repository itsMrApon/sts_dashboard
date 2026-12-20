import { NextRequest, NextResponse } from 'next/server'
import { onAuthenticateUser } from '@/actions/auth'
import { createConnectState } from '@/lib/stripe/connectState'
import { getStripeAuthLink } from '@/lib/stripe/utils'

export const dynamic = 'force-dynamic'

/**
 * GET /api/stripe-connect/start — the Settings "Connect with Stripe" button. Sends the signed-in
 * creator to Stripe with a fresh signed state (made at click time, so it can expire quickly).
 */
export async function GET(request: NextRequest) {
  const auth = await onAuthenticateUser()
  if (!auth.user) return NextResponse.redirect(new URL('/sign-in', request.url))
  try {
    return NextResponse.redirect(getStripeAuthLink('/api/stripe-connect', createConnectState(auth.user.id)))
  } catch (error) {
    console.error('Stripe Connect start failed:', error)
    return NextResponse.redirect(new URL('/settings?success=false&message=Stripe+isn%E2%80%99t+set+up+yet.+Try+again+later.', request.url))
  }
}
