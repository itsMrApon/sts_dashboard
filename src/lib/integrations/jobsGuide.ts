import type { PromptTabId } from '@/components/ui/dev-tool-landing-page'

/**
 * Words for Integrations → Connectors → Cron jobs (the background jobs page). Platform owners get
 * the setup guide; every other creator gets `creator`, which only explains what runs. Same shape as the channel and lead source pages: a three-step walkthrough and, for
 * each step, the steps to copy. Steps 1 and 2 also have the terminal lines. The step text names
 * the cards on the page (Schedule, Inngest), so it stays in sync with them.
 */

export type JobsPrompt = { id: PromptTabId; label: string; fileName: string; text: string }

type JobsStep = {
  title: string
  /** One line beside the step number in the walkthrough. */
  walkthrough: string
  steps: string[]
  /** The same step as shell commands, when there are any. */
  script?: string
}

export const JOBS_GUIDE = {
  label: 'Cron jobs',
  heroDescription:
    'Click a walkthrough step, then copy the steps. Inngest runs every scheduled job in the sts-jobs-worker container on your own server. Step 1 sets its keys. Step 2 deploys the worker. Step 3 runs the jobs once to check. Only platform owners see this page.',
  featuresDescription:
    'Reminders, review requests, the morning summary, cleanup, lead intel, the Google Maps search, Questions and scheduled /ai jobs all run on Inngest.',
  steps: [
    {
      title: 'Add the keys',
      walkthrough: 'Copy the Event key and Signing key from Inngest into .env.production.',
      steps: [
        'Open app.inngest.com → Production → Manage, copy the Event key and the Signing key.',
        'Put them in .env.production as INNGEST_EVENT_KEY and INNGEST_SIGNING_KEY.',
      ],
      script: ['# .env.production', 'INNGEST_EVENT_KEY=…', 'INNGEST_SIGNING_KEY=…'].join('\n'),
    },
    {
      title: 'Deploy the worker',
      walkthrough: 'Deploy the app; the sts-jobs-worker container restarts on the same image.',
      steps: [
        'Deploy the app with scripts/deploy.sh. It restarts the sts-jobs-worker container on the new image.',
        'The first time only, start the worker with scripts/deploy-workers.sh jobs-worker.',
        'On your own computer, jobs run only with npx inngest-cli@latest dev and INNGEST_DEV=1 in .env.',
      ],
      script: ['scripts/deploy.sh', '', '# first time only', 'scripts/deploy-workers.sh jobs-worker'].join('\n'),
    },
    {
      title: 'Check it runs',
      walkthrough: 'Test the worker, then Run lead jobs now and watch it in the Inngest dashboard.',
      steps: [
        'Press Test worker in the Inngest card. It proves the worker is connected and can reach the database.',
        'Press Run lead jobs now in Schedule. It starts today’s lead intel and Google Maps search instead of waiting for 01:00 UTC.',
        'Open the Inngest dashboard and check the run finished.',
      ],
    },
  ] satisfies [JobsStep, JobsStep, JobsStep],
  /** What a creator who doesn't run the platform reads: what runs, and that there is nothing to set up. */
  creator: {
    heroDescription:
      'Cron jobs are the things sts-ai does for you on a schedule, while you’re away. The platform team keeps them running; you don’t need to set anything up here.',
    steps: [
      {
        title: 'What runs',
        walkthrough: 'Reminders, review requests, your morning summary, lead intel and your scheduled /ai jobs.',
        steps: [
          'Reminders and review requests go out on time for your projects and bookings.',
          'Your morning summary, the daily lead intel and your Google Maps search (01:00 UTC) arrive without you pressing anything.',
          'Jobs you schedule in /ai run at the times you set. Pause or stop them from Notifications.',
        ],
      },
      {
        title: 'Who runs it',
        walkthrough: 'Inngest runs them. The platform team manages it.',
        steps: ['Inngest runs every scheduled job on the sts-ai server. Your jobs keep their schedule; nothing to set up.'],
      },
      {
        title: 'Where to check',
        walkthrough: 'Results and anything that needs you show up in Notifications (the STS button, top right).',
        steps: [
          'Open Notifications (the STS button, top right) to see scheduled jobs, run one now, pause or stop it.',
          'If the Schedule card here says jobs are not running, the platform team is on it. Nothing to do on your side.',
        ],
      },
    ] satisfies [JobsStep, JobsStep, JobsStep],
  },
}

/** Owners get the setup steps (and the CLI tab); everyone else gets the creator explanation. */
export function jobsPrompts(forOwner = true): Record<number, JobsPrompt[]> {
  const steps: JobsStep[] = forOwner ? JOBS_GUIDE.steps : JOBS_GUIDE.creator.steps
  return Object.fromEntries(
    steps.map((step, index) => {
      const prompts: JobsPrompt[] = [
        {
          id: 'universal',
          label: 'Steps',
          fileName: `${index + 1}-jobs.md`,
          text: [`# Cron jobs · Step ${index + 1}: ${step.title}`, '', ...step.steps.map((line, n) => `${n + 1}. ${line}`)].join('\n'),
        },
      ]
      if ('script' in step && step.script) prompts.push({ id: 'cli', label: 'CLI', fileName: `${index + 1}-jobs.sh`, text: step.script })
      return [index + 1, prompts]
    }),
  )
}
