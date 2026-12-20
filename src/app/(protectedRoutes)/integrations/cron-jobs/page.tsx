import { redirect } from 'next/navigation'
import { onAuthenticateUser } from '@/actions/auth'
import { SETUP_LINKS } from '@/lib/integrations/setupLinks'
import { loadInngestStatus } from '@/lib/jobs/inngestStatus'
import { isPlatformOwner } from '@/lib/platform/platformOwner'
import { JobsLanding } from '../_components/JobsLanding'

/**
 * Cron jobs: Inngest runs every creator's jobs. Every creator sees whether it runs; only platform
 * owners start the lead jobs or test the worker.
 */
export default async function CronJobsPage() {
  const auth = await onAuthenticateUser()
  if (!auth.user) redirect('/sign-in')
  const canManage = isPlatformOwner(auth.user.email)
  const inngest = await loadInngestStatus()

  return (
    <JobsLanding
      canManage={canManage}
      inngest={inngest}
      local={process.env.NODE_ENV !== 'production'}
      setup={canManage ? { links: SETUP_LINKS.inngest.links, note: SETUP_LINKS.inngest.note } : null}
    />
  )
}
