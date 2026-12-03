import { redirect } from 'next/navigation'

/** The old address of Cron jobs. */
export default function OldTriggerPage() {
  redirect('/integrations/cron-jobs')
}
