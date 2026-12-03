import { redirect } from 'next/navigation'
import { onAuthenticateUser } from '@/actions/auth'
import { SETUP_LINKS } from '@/lib/integrations/setupLinks'
import { activeJobProvider, loadInngestStatus } from '@/lib/jobs/jobProvider'
import { loadTriggerSettings } from '@/lib/jobs/triggerSettings'
import { isPlatformOwner } from '@/lib/platform/platformOwner'
import { JobsLanding } from '../_components/JobsLanding'

/**
 * Cron jobs: Inngest (primary) or trigger.dev (backup) runs every creator's jobs. Every creator sees
 * which runner is active and whether it is set up; only platform owners switch runners, test them or
 * change the trigger.dev key, so nobody else gets the key hint or the project ref.
 */
export default async function CronJobsPage() {
  const auth = await onAuthenticateUser()
  if (!auth.user) redirect('/sign-in')
  const canManage = isPlatformOwner(auth.user.email)
  const [loaded, active, inngest] = await Promise.all([loadTriggerSettings(), activeJobProvider(), loadInngestStatus()])
  const settings = canManage ? loaded : { ...loaded, keyHint: null, projectRef: null }

  return (
    <JobsLanding
      active={active}
      canManage={canManage}
      settings={settings}
      inngest={inngest}
      local={process.env.NODE_ENV !== 'production'}
      setup={canManage ? { links: [...SETUP_LINKS.inngest.links, ...SETUP_LINKS.trigger.links], note: SETUP_LINKS.inngest.note } : null}
    />
  )
}
