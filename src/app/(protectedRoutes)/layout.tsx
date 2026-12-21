import React from 'react'
import { onAuthenticateUser } from '../../actions/auth'
import Sidebar from '@/components/ReusableComponent/LayoutComponent/Sidebar'
import MobileNav from '@/components/ReusableComponent/LayoutComponent/MobileNav'
import { redirect } from 'next/navigation'
import Header from '@/components/ReusableComponent/LayoutComponent/Header'
import { startPerf, timeAsync } from '@/lib/dev/perf'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { getBusinessLogo } from '@/lib/business/logoStore'
import { CONNECTION_LOST_MESSAGE } from '@/lib/prismaErrors'

type Props = {
  children: React.ReactNode
}

/**
 * Protected layout: auth-only. Stripe/LiveKit are not fetched here so that
 * routes that don't need them (e.g. /services, /lead, /settings) get fast TTFB.
 * Header loads that data client-side only when the Create flow is needed.
 */
const Layout = async ({ children }: Props) => {
  const timer = startPerf('route.layout.protected')
  const userExists = await timeAsync('route.layout.protected.auth', () =>
    onAuthenticateUser(),
  )

  // A failed lookup (DB down) is not "signed out": redirecting would bounce a signed-in user
  // between /sign-in and here. Throw so the error boundary offers a retry instead.
  if (userExists.status === 500) {
    throw new Error(
      userExists.error === 'DATABASE_UNAVAILABLE' ? CONNECTION_LOST_MESSAGE : 'Could not load your account.',
    )
  }
  if (!userExists.user) {
    redirect('/sign-in')
  }

  // Single-business model: every creator names their business once before using the app.
  // The logo is read alongside, so it adds no wait.
  const [business, logo] = await Promise.all([
    timeAsync('route.layout.protected.business', () => getCreatorBusiness(userExists.user!.id)),
    getBusinessLogo(userExists.user.id).catch(() => null),
  ])
  if (!business) {
    redirect('/onboarding')
  }
  // Setup not finished: back to the step they were on.
  if (business.onboardingStep) {
    redirect('/onboarding')
  }

  const rendered = (
    <div className="flex w-full min-h-screen">
      <Sidebar logo={logo} />
      {/* min-w-0: lets wide children shrink instead of pushing the page sideways on phones.
          overflow-x-clip (not hidden): hidden makes this a scroll container, which breaks sticky panels. */}
      <div className="container mx-auto flex w-full min-w-0 min-h-screen flex-col overflow-x-clip px-4 scrollbar-hide">
        <Header user={userExists.user} />
        {/* pb-24 on phones keeps the last content above the bottom tab bar. */}
        <div className="flex-1 pt-6 pb-24 md:py-10">{children}</div>
      </div>
      <MobileNav />
    </div>
  )
  timer.end()
  return rendered
}
export default Layout
