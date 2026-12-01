'use client'

import { useSyncExternalStore } from 'react'
import { UserButton } from '@clerk/nextjs'

const subscribeNoop = () => () => {}

/**
 * Clerk's account button, mounted only after hydration.
 *
 * `UserButton` renders from `clerk.loaded`, which is always false on the server but can already be
 * true on the client's first render when clerk-js loads before React hydrates. That race makes the
 * server and client HTML differ (a hydration error). Rendering a same-size placeholder until the
 * client has hydrated keeps both renders identical.
 */
export default function AccountButton() {
  const hydrated = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  )

  if (!hydrated) {
    return <span aria-hidden className="block h-7 w-7 rounded-full bg-muted" />
  }
  return <UserButton />
}
