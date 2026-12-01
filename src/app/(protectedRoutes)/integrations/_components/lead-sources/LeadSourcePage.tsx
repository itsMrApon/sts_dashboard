import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { onAuthenticateUser } from '@/actions/auth'
import { loadLeadConnectionSettings, type LeadConnectionSettings } from '@/lib/leads/leadConnectionSettings'
import { setupLinksFor } from '@/lib/integrations/setupLinks'

type Setup = ReturnType<typeof setupLinksFor>

/**
 * /integrations/fathom, /google and /serper: loads the creator's lead connection settings and the
 * "Where to get it" links; the page's settings component draws the shared integration page.
 */
export async function LeadSourcePage({
  setupKind,
  children,
}: {
  /** Which "Where to get it" links to show (lib/integrations/setupLinks). */
  setupKind: string
  children: (settings: LeadConnectionSettings, setup: Setup) => ReactNode
}) {
  const auth = await onAuthenticateUser()
  if (!auth.user) redirect('/sign-in')
  const settings = await loadLeadConnectionSettings(auth.user.id)
  return <>{children(settings, setupLinksFor(setupKind))}</>
}
