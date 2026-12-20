import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { onAuthenticateUser } from '@/actions/auth'
import { LeadViewport } from './LeadViewport'
import { LeadUnavailableState } from './LeadUnavailableState'

type SignedInUser = { id: string; email: string; name: string }

/**
 * Shared frame for the Lead pages: the page fills the height. (No section tabs: the folders on
 * /lead open List, Automation and Calendar.)
 */
export async function LeadSectionPage({
  children,
  fullBleed = false,
}: {
  children: (user: SignedInUser) => ReactNode
  /** Edge to edge of the screen, with no side padding (Lead → Import). */
  fullBleed?: boolean
}) {
  const auth = await onAuthenticateUser()
  if (auth.status === 500) return <LeadUnavailableState />
  if (!auth.user) redirect('/sign-in')
  const user = { id: auth.user.id, email: auth.user.email || '', name: auth.user.name }

  return (
    <div className="flex w-full flex-col gap-3">
      <LeadViewport fullBleed={fullBleed}>{children(user)}</LeadViewport>
    </div>
  )
}

/** A section with nothing in it yet. */
export function LeadSectionEmpty({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex h-full min-h-[320px] items-center justify-center rounded-xl p-8 text-center">
      <div className="max-w-sm space-y-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{body}</p>
      </div>
    </div>
  )
}
