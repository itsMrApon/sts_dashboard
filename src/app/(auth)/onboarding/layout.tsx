import type { ReactNode } from 'react'
import AccountButton from '@/components/ReusableComponent/AccountButton'

/**
 * Setup has no app sidebar, so the Clerk account button is pinned where the sidebar keeps it
 * (bottom-left): someone who signed in with the wrong email can switch account or sign out.
 */
export default function OnboardingLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <div className="fixed bottom-4 left-4 z-50 md:bottom-10 md:left-[42px]">
        <AccountButton />
      </div>
    </>
  )
}
