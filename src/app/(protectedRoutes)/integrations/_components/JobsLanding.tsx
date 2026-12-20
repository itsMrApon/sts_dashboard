'use client'

import { useRouter } from 'next/navigation'
import { useMemo, useTransition } from 'react'
import { Activity, Server } from 'lucide-react'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import type { FeatureCard } from '@/components/ui/dev-tool-landing-page'
import { runDailyLeadJobsNow, testInngestWorker } from '@/actions/jobRunner'
import { guardAction } from '@/lib/clientActionErrors'
import type { InngestStatus } from '@/lib/jobs/inngestStatus'
import { JOBS_GUIDE, jobsPrompts } from '@/lib/integrations/jobsGuide'
import type { IntegrationSetupLink } from '@/lib/integrations/setupLinks'
import { CARD_GLOW, CardBody, CardHint, CardWarning } from './ChannelLanding'
import { IntegrationLanding, landingButton, landingHeaderAction, toPromptTabs } from './IntegrationLanding'

/**
 * Integrations → Connectors → Cron jobs: Inngest runs every creator's background jobs, on the
 * shared integration page. Two cards: Schedule (what runs, and a run now) and Inngest (its
 * worker). Every creator sees the status; only platform owners (`canManage`) get the run and the
 * test. The actions check again.
 */

type ActionResult = { ok: true; message?: string } | { ok: false; error: string }

function timeAgo(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`
}

function StatusPill({ tone, children }: { tone: 'active' | 'ready' | 'off'; children: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-medium',
        tone === 'active' ? 'text-emerald-400' : tone === 'ready' ? 'text-zinc-300' : 'text-zinc-500',
      )}
    >
      <span className={cn('size-1.5 rounded-full', tone === 'active' ? 'bg-emerald-400' : tone === 'ready' ? 'bg-zinc-400' : 'bg-zinc-600')} aria-hidden />
      {children}
    </span>
  )
}

export function JobsLanding({
  canManage,
  inngest,
  local,
  setup,
}: {
  /** Platform owner: may start the lead jobs and test the worker. */
  canManage: boolean
  inngest: InngestStatus
  /** Running on a developer's computer (next dev): it reads .env, not the server's .env.production. */
  local: boolean
  setup?: { links: IntegrationSetupLink[]; note?: string } | null
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const promptTabsByStep = useMemo(() => toPromptTabs(jobsPrompts(canManage)), [canManage])
  const guideSteps = canManage ? JOBS_GUIDE.steps : JOBS_GUIDE.creator.steps

  const inngestReady = inngest.canSend && inngest.workerKeySet

  const run = (action: () => Promise<ActionResult>, fallback: string, after?: () => void) =>
    startTransition(
      guardAction(async () => {
        const result = await action()
        if (result.ok) {
          toast.success(result.message ?? fallback)
          after?.()
        } else toast.error(result.error)
        router.refresh()
      }),
    )

  const missingInngest = [!inngest.canSend && 'INNGEST_EVENT_KEY', !inngest.workerKeySet && 'INNGEST_SIGNING_KEY'].filter(Boolean).join(' and ')

  const features: FeatureCard[] = [
    {
      id: 'schedule',
      title: 'Schedule',
      description: 'What runs on its own every day, for every creator. Times are UTC.',
      icon: Activity,
      accent: 'text-emerald-400',
      glow: CARD_GLOW.emerald,
      proof: {
        label: inngestReady ? 'Running' : 'Paused',
        lines: [
          { text: 'lead intel + Google Maps: daily 01:00', dim: false },
          { text: 'morning summary: daily 01:30', dim: true },
          { text: 'follow-ups: every 30 min', dim: true },
        ],
      },
      extra: (
        <CardBody>
          <StatusPill tone={inngestReady ? 'active' : 'off'}>{inngestReady ? 'Inngest is running the jobs' : 'Jobs are not running'}</StatusPill>
          {!inngestReady && !canManage ? (
            <CardWarning>Scheduled jobs are paused while the platform team sets up Inngest. Nothing to do on your side.</CardWarning>
          ) : !inngestReady ? (
            local ? (
              <CardWarning>
                On this computer, jobs don’t run: your local .env has no {missingInngest}. That’s normal while you develop. The live server reads its
                own keys from .env.production.
              </CardWarning>
            ) : (
              <CardWarning tone="rose">Inngest isn’t set up, so no jobs run. Add {missingInngest} to .env.production and deploy.</CardWarning>
            )
          ) : null}
          {canManage ? (
            <>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button type="button" disabled={pending || !inngestReady} onClick={() => run(runDailyLeadJobsNow, 'Lead jobs started')} className={landingButton.light}>
                  Run lead jobs now
                </button>
              </div>
              <CardHint>Starts today’s lead intel and Google Maps search instead of waiting for 01:00 UTC.</CardHint>
            </>
          ) : (
            <CardHint>Managed by the sts-ai platform team.</CardHint>
          )}
        </CardBody>
      ),
    },
    {
      id: 'inngest',
      title: 'Inngest',
      description: 'Inngest runs the jobs in the sts-jobs-worker container on your own server. Its two keys live in .env.production.',
      icon: Server,
      accent: 'text-rose-400',
      glow: CARD_GLOW.rose,
      proof: {
        label: 'Worker',
        lines: [
          { text: 'container: sts-jobs-worker', dim: false },
          { text: `event key: ${inngest.dev ? 'local dev server' : inngest.canSend ? 'set' : 'missing'}`, dim: true },
          { text: `signing key: ${inngest.dev ? 'local dev server' : inngest.workerKeySet ? 'set' : 'missing'}`, dim: true },
        ],
      },
      extra: (
        <CardBody>
          {inngestReady ? (
            <p className="text-sm text-zinc-300">
              {inngest.dev ? 'Using the local Inngest dev server. ' : ''}
              {inngest.lastPingAt ? `The worker last answered ${timeAgo(inngest.lastPingAt)}.` : 'The worker hasn’t been tested yet.'}
            </p>
          ) : !canManage ? (
            <p className="text-sm text-zinc-400">Not set up yet.</p>
          ) : (
            <CardWarning>
              {local
                ? `Not set on this computer: your local .env has no ${missingInngest}. To run jobs locally, start npx inngest-cli@latest dev and add INNGEST_DEV=1 to .env.`
                : `Missing ${missingInngest} in .env.production. Add them and deploy the app.`}
            </CardWarning>
          )}
          {canManage ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={pending || !inngestReady} onClick={() => run(testInngestWorker, 'The worker answered')} className={landingButton.light}>
                {pending ? 'Waiting…' : 'Test worker'}
              </button>
              <a href="https://app.inngest.com" target="_blank" rel="noopener noreferrer" className={landingButton.secondary}>
                Open Inngest
              </a>
            </div>
          ) : null}
        </CardBody>
      ),
    },
  ]

  return (
    <IntegrationLanding
      label={JOBS_GUIDE.label}
      backLabel="All connectors"
      headerAction={
        canManage ? (
        <a href="https://app.inngest.com" target="_blank" rel="noopener noreferrer" className={landingHeaderAction}>
          Dashboard
        </a>
        ) : undefined
      }
      badge="Inngest"
      heroDescription={canManage ? JOBS_GUIDE.heroDescription : JOBS_GUIDE.creator.heroDescription}
      explanations={{ 1: guideSteps[0].walkthrough, 2: guideSteps[1].walkthrough, 3: guideSteps[2].walkthrough }}
      promptTabsByStep={promptTabsByStep}
      defaultPromptTab="universal"
      defaultStep={canManage && inngestReady ? 3 : 1}
      featuresDescription={JOBS_GUIDE.featuresDescription}
      features={features}
      setup={setup}
    />
  )
}
