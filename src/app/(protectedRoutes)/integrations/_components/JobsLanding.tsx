'use client'

import { useRouter } from 'next/navigation'
import { useMemo, useState, useTransition } from 'react'
import { Activity, KeyRound, Server } from 'lucide-react'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import type { FeatureCard } from '@/components/ui/dev-tool-landing-page'
import { setJobRunner, testInngestWorker } from '@/actions/jobRunner'
import { clearTriggerDevSettings, runDailyLeadJobsNow, saveTriggerDevSettings, testTriggerDevConnection } from '@/actions/triggerDev'
import { guardAction } from '@/lib/clientActionErrors'
import type { InngestStatus, JobProvider } from '@/lib/jobs/jobProvider'
import type { TriggerSettings } from '@/lib/jobs/triggerSettings'
import { JOBS_GUIDE, jobsPrompts } from '@/lib/integrations/jobsGuide'
import type { IntegrationSetupLink } from '@/lib/integrations/setupLinks'
import { CARD_GLOW, CardBody, CardHint, CardWarning } from './ChannelLanding'
import { IntegrationLanding, LandingField, landingButton, landingFieldClass, landingHeaderAction, toPromptTabs } from './IntegrationLanding'

/**
 * Integrations → Connectors → Cron jobs: which system runs every creator's background jobs, on
 * the shared integration page. Three cards: Job runner (the switch and a test run), trigger.dev
 * (its key) and Inngest (its worker). Every creator sees the status; only platform owners
 * (`canManage`) get the switch, the tests and the key form. The actions check again.
 */

type ActionResult = { ok: true; message?: string } | { ok: false; error: string }

const ENV_LABEL: Record<string, string> = {
  development: 'dev',
  staging: 'staging',
  production: 'prod',
  preview: 'preview',
  unknown: 'unknown',
}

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
  active,
  canManage,
  settings,
  inngest,
  local,
  setup,
}: {
  active: JobProvider
  /** Platform owner: may switch runners, run tests and change the trigger.dev key. */
  canManage: boolean
  settings: TriggerSettings
  inngest: InngestStatus
  /** Running on a developer's computer (next dev): it reads .env, not the server's .env.production. */
  local: boolean
  setup?: { links: IntegrationSetupLink[]; note?: string } | null
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [secretKey, setSecretKey] = useState('')
  const [projectRef, setProjectRef] = useState('')
  const promptTabsByStep = useMemo(() => toPromptTabs(jobsPrompts(canManage)), [canManage])
  const guideSteps = canManage ? JOBS_GUIDE.steps : JOBS_GUIDE.creator.steps

  const triggerReady = settings.source !== 'none'
  const inngestReady = inngest.canSend && inngest.workerKeySet
  const activeName = active === 'inngest' ? 'Inngest' : 'trigger.dev'
  const activeReady = active === 'inngest' ? inngestReady : triggerReady
  const triggerDashboard = settings.projectRef ? `https://cloud.trigger.dev/projects/v3/${settings.projectRef}` : 'https://cloud.trigger.dev'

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

  const saveKeys = () => {
    if (!secretKey.trim() && !projectRef.trim()) {
      toast.error('Paste a secret key or a project ref first.')
      return
    }
    run(() => saveTriggerDevSettings({ secretKey, projectRef }), 'trigger.dev saved', () => {
      setSecretKey('')
      setProjectRef('')
    })
  }

  const runners: { id: JobProvider; name: string; ready: boolean }[] = [
    { id: 'inngest', name: 'Inngest', ready: inngestReady },
    { id: 'trigger', name: 'trigger.dev', ready: triggerReady },
  ]

  const missingInngest = [!inngest.canSend && 'INNGEST_EVENT_KEY', !inngest.workerKeySet && 'INNGEST_SIGNING_KEY'].filter(Boolean).join(' and ')

  const features: FeatureCard[] = [
    {
      id: 'runner',
      title: 'Job runner',
      description: `${activeName} runs every creator’s jobs now${active === 'inngest' ? ' (primary)' : ''}. The other stays ready as a backup: switch here if one is down, and the next run moves over.`,
      icon: Activity,
      accent: 'text-emerald-400',
      glow: CARD_GLOW.emerald,
      proof: {
        label: 'Active',
        lines: [
          { text: `runner: ${active === 'inngest' ? 'inngest' : 'trigger.dev'}`, dim: false },
          { text: `backup: ${active === 'inngest' ? `trigger.dev (${triggerReady ? 'ready' : 'not set up'})` : `inngest (${inngestReady ? 'ready' : 'not set up'})`}`, dim: true },
          { text: 'lead intel: daily 01:00 UTC', dim: true },
        ],
      },
      extra: (
        <CardBody>
          <ul className="max-w-md space-y-2">
            {runners.map((runner) => {
              const isActive = active === runner.id
              return (
                <li key={runner.id} className="flex items-center justify-between gap-3 rounded-lg bg-[#0d0d0f] px-3 py-2">
                  <span className="flex items-center gap-3">
                    <span className="font-medium text-zinc-100">{runner.name}</span>
                    <StatusPill tone={isActive ? 'active' : runner.ready ? 'ready' : 'off'}>{isActive ? 'Active' : runner.ready ? 'Ready' : 'Not set up'}</StatusPill>
                  </span>
                  {!isActive && canManage ? (
                    <button type="button" disabled={pending} onClick={() => run(() => setJobRunner(runner.id), 'Switched')} className={landingButton.secondary}>
                      Make active
                    </button>
                  ) : null}
                </li>
              )
            })}
          </ul>
          {!activeReady && !canManage ? (
            <CardWarning>Scheduled jobs are paused while the platform team sets up {activeName}. Nothing to do on your side.</CardWarning>
          ) : !activeReady ? (
            local ? (
              <CardWarning>
                On this computer, jobs don’t run: {active === 'inngest' ? `your local .env has no ${missingInngest}` : 'your local .env has no trigger.dev key'}. That’s
                normal while you develop. The live server reads its own keys from .env.production.
              </CardWarning>
            ) : (
              <CardWarning tone="rose">
                {activeName} is active but isn’t set up, so no jobs run.{' '}
                {active === 'inngest' ? `Add ${missingInngest} to .env.production and deploy` : 'Add a key in the trigger.dev card'}, or make the other one active.
              </CardWarning>
            )
          ) : null}
          {canManage ? (
            <>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button type="button" disabled={pending} onClick={() => run(runDailyLeadJobsNow, 'Lead jobs started')} className={landingButton.light}>
                  Run lead jobs now
                </button>
              </div>
              <CardHint>Starts today’s lead intel on {activeName} instead of waiting for 01:00 UTC.</CardHint>
            </>
          ) : (
            <CardHint>Managed by the sts-ai platform team. Your scheduled jobs run on {activeName}{active === 'inngest' ? '' : ' (the backup)'}.</CardHint>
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
    {
      id: 'trigger',
      title: 'trigger.dev',
      description: 'The secret key lets sts-ai start jobs in your trigger.dev project. The tasks themselves are deployed with npm run trigger:deploy.',
      icon: KeyRound,
      accent: 'text-amber-400',
      glow: CARD_GLOW.amber,
      proof: {
        label: 'Connection',
        lines: [
          {
            text: !triggerReady ? 'key: not set' : canManage ? `key: ${ENV_LABEL[settings.environment ?? 'unknown']} …${settings.keyHint ?? ''} (${settings.source === 'saved' ? 'saved here' : 'from env'})` : 'key: set',
            dim: !triggerReady,
          },
          { text: canManage ? `project: ${settings.projectRef ?? 'not set'}` : `status: ${triggerReady ? 'ready as backup' : 'not set up'}`, dim: true },
          { text: 'deploy: npm run trigger:deploy', dim: true },
        ],
      },
      extra: !canManage ? (
        <CardBody>
          <p className="text-sm text-zinc-400">{triggerReady ? 'Ready as the backup runner.' : 'Not set up yet.'} The platform team manages its key.</p>
        </CardBody>
      ) : (
        <CardBody>
          {settings.storageMissing ? (
            <CardWarning>The settings table isn’t in the database yet, so keys can’t be saved here. Run the latest Prisma migration first.</CardWarning>
          ) : null}
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault()
              saveKeys()
            }}
          >
            <LandingField label="Secret key" htmlFor="trigger-secret">
              <input
                id="trigger-secret"
                type="password"
                autoComplete="off"
                className={landingFieldClass}
                placeholder={triggerReady ? 'Leave blank to keep the current key' : 'tr_prod_… or tr_dev_…'}
                value={secretKey}
                onChange={(event) => setSecretKey(event.target.value)}
              />
            </LandingField>
            <LandingField label="Project ref" htmlFor="trigger-project">
              <input
                id="trigger-project"
                autoComplete="off"
                className={landingFieldClass}
                placeholder={settings.projectRef ?? 'proj_…'}
                value={projectRef}
                onChange={(event) => setProjectRef(event.target.value)}
              />
            </LandingField>
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="submit" disabled={pending || settings.storageMissing} className={landingButton.light}>
                Save
              </button>
              <button type="button" disabled={pending || !triggerReady} onClick={() => run(testTriggerDevConnection, 'Connected')} className={landingButton.secondary}>
                Test connection
              </button>
              <a href={triggerDashboard} target="_blank" rel="noopener noreferrer" className={landingButton.secondary}>
                Open trigger.dev
              </a>
              {settings.source === 'saved' ? (
                <button type="button" disabled={pending} onClick={() => run(clearTriggerDevSettings, 'Saved keys cleared')} className={landingButton.danger}>
                  Clear
                </button>
              ) : null}
            </div>
          </form>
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
        <a href={active === 'inngest' ? 'https://app.inngest.com' : triggerDashboard} target="_blank" rel="noopener noreferrer" className={landingHeaderAction}>
          Dashboard
        </a>
        ) : undefined
      }
      badge="Inngest + trigger.dev"
      heroDescription={canManage ? JOBS_GUIDE.heroDescription : JOBS_GUIDE.creator.heroDescription}
      explanations={{ 1: guideSteps[0].walkthrough, 2: guideSteps[1].walkthrough, 3: guideSteps[2].walkthrough }}
      promptTabsByStep={promptTabsByStep}
      defaultPromptTab="universal"
      defaultStep={canManage && activeReady ? 3 : 1}
      featuresDescription={JOBS_GUIDE.featuresDescription}
      features={features}
      setup={setup}
    />
  )
}
