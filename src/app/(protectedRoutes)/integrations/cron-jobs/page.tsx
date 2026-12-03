import { redirect } from 'next/navigation'
import { onAuthenticateUser } from '@/actions/auth'
import { SETUP_LINKS } from '@/lib/integrations/setupLinks'
import { activeJobProvider, loadInngestStatus } from '@/lib/jobs/jobProvider'
import { loadTriggerSettings } from '@/lib/jobs/triggerSettings'
import { isPlatformOwner } from '@/lib/platform/platformOwner'
import { JobsLanding } from '../_components/JobsLanding'

/** Cron jobs: Inngest (primary) or trigger.dev (backup) runs every creator's jobs. Only platform owners see this page. */
export default async function CronJobsPage() {
  const auth = await onAuthenticateUser()
  if (!auth.user) redirect('/sign-in')
  if (!isPlatformOwner(auth.user.email)) redirect('/integrations')
  const [settings, active, inngest] = await Promise.all([loadTriggerSettings(), activeJobProvider(), loadInngestStatus()])

  return (
    <JobsLanding
      active={active}
      settings={settings}
      inngest={inngest}
      local={process.env.NODE_ENV !== 'production'}
      setup={{ links: [...SETUP_LINKS.inngest.links, ...SETUP_LINKS.trigger.links], note: SETUP_LINKS.inngest.note }}
    />
  )
}
