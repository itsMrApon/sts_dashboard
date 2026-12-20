import { NextRequest, NextResponse } from 'next/server'
import { onAuthenticateUser } from '@/actions/auth'
import { prismaClient } from '@/lib/prismaClient'
import { stripe } from '@/lib/stripe'
import { readConnectState } from '@/lib/stripe/connectState'

export const dynamic = 'force-dynamic'

/**
 * GET /api/stripe-connect — where Stripe sends the creator back after they approve the connection.
 *
 * The Stripe account is saved only on the account of the creator who is signed in, and only when
 * the signed state (from /api/stripe-connect/start) names that same creator. Without that, anyone
 * who knew a creator's id could attach their own Stripe account and receive that creator's sales.
 */
const backToSettings = (request: NextRequest, ok: boolean, message: string) =>
  NextResponse.redirect(new URL(`/settings?success=${ok}&message=${encodeURIComponent(message)}`, request.url))

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  // The creator pressed Cancel on Stripe, or Stripe refused.
  if (params.get('error')) return backToSettings(request, false, 'Stripe wasn’t connected.')

  const code = params.get('code')
  const state = params.get('state')
  if (!code || !state) return backToSettings(request, false, 'Stripe didn’t send back what we need. Try again.')

  const stateUserId = readConnectState(state)
  if (!stateUserId) return backToSettings(request, false, 'That link expired. Press Connect with Stripe again.')

  const auth = await onAuthenticateUser()
  if (!auth.user) return NextResponse.redirect(new URL('/sign-in', request.url))
  if (auth.user.id !== stateUserId) {
    console.warn('Stripe Connect callback: state is for another account; nothing saved')
    return backToSettings(request, false, 'This connection was started from another account. Nothing was saved.')
  }

  try {
    const response = await stripe.oauth.token({ grant_type: 'authorization_code', code })
    if (!response.stripe_user_id) throw new Error('Stripe sent no account id')
    await prismaClient.user.update({ where: { id: auth.user.id }, data: { stripeConnectId: response.stripe_user_id } })
    return backToSettings(request, true, 'Stripe account connected.')
  } catch (error) {
    console.error('Stripe Connect callback failed:', error)
    return backToSettings(request, false, 'Couldn’t connect Stripe. Try again.')
  }
}
