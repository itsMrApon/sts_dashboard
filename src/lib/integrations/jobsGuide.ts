import type { PromptTabId } from '@/components/ui/dev-tool-landing-page'

/**
 * Words for Integrations → Connectors → Cron jobs (the background jobs page). Platform owners get
 * the setup guide; every other creator gets `creator`, which only explains what runs. Same shape as the channel and lead source pages: a three-step walkthrough and, for
 * each step, the steps to copy. Step 2 also has the terminal commands. The step text names the
 * cards on the page (Job runner, trigger.dev, Inngest), so it stays in sync with them.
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

/** Env vars the jobs need in the trigger.dev project (its dashboard → Environment variables). */
export const TRIGGER_JOB_ENV_VARS = [
  'DATABASE_URL',
  'ENCRYPTION_KEY',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'NEXT_PUBLIC_APP_URL',
  'SCRAPE_AGENT_URL',
  'SCRAPE_AGENT_API_KEY',
]

export const JOBS_GUIDE = {
  label: 'Cron jobs',
  heroDescription:
    'Click a walkthrough step, then copy the steps. Inngest is the primary runner and trigger.dev the backup. Step 1 picks which one runs the jobs. Step 2 sets it up. Step 3 runs the jobs once to check. Only platform owners see this page.',
  featuresDescription:
    'Reminders, review requests, the morning summary, cleanup, Instagram DMs, lead intel, Questions and scheduled /ai jobs all run on the job runner you pick. The other stays ready as a backup, and a job never runs on both.',
  steps: [
    {
      title: 'Pick a runner',
      walkthrough: 'Inngest is primary. Switch to trigger.dev in Job runner only if Inngest is down.',
      steps: [
        'Inngest runs the jobs in the sts-jobs-worker container on your own server. Nothing to deploy elsewhere.',
        'trigger.dev runs the jobs on trigger.dev’s servers. You deploy the tasks there with npm run trigger:deploy.',
        'In Job runner, press Make active on the one you want. Switching takes effect at the next run.',
      ],
    },
    {
      title: 'Set it up',
      walkthrough: 'Inngest: put its two keys in .env.production. trigger.dev: paste the secret key and deploy the tasks.',
      steps: [
        'Inngest: copy the Event key and Signing key from app.inngest.com (Production), put them in .env.production as INNGEST_EVENT_KEY and INNGEST_SIGNING_KEY, then deploy the app.',
        'trigger.dev (backup): make a project at cloud.trigger.dev, then paste its secret key (tr_prod_…) and project ref (proj_…) into the trigger.dev card and Save.',
        `In the trigger.dev project → Environment variables (Production), add: ${TRIGGER_JOB_ENV_VARS.join(', ')}. SCRAPE_AGENT_URL must be a public address, not localhost.`,
        'Deploy the tasks from the machine you deploy from: npm run trigger:deploy. Without a deploy, nothing runs on trigger.dev.',
      ],
      script: [
        '# Inngest: the keys go in .env.production, then deploy the app',
        '# INNGEST_EVENT_KEY=…',
        '# INNGEST_SIGNING_KEY=…',
        'scripts/deploy.sh',
        '',
        '# trigger.dev (backup): deploy the tasks in src/trigger to production',
        'npx trigger.dev@latest login',
        'npm run trigger:deploy',
      ].join('\n'),
    },
    {
      title: 'Check it runs',
      walkthrough: 'Test the connection, then Run lead jobs now and watch it in the runner’s dashboard.',
      steps: [
        'Inngest: press Test worker in the Inngest card. trigger.dev: press Test connection in the trigger.dev card.',
        'Press Run lead jobs now in Job runner. It starts today’s lead intel instead of waiting for 01:00 UTC.',
        'Open the runner’s dashboard (the links in each card) and check the run finished.',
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
          'Your morning summary and the daily lead intel (01:00 UTC) arrive without you pressing anything.',
          'Jobs you schedule in /ai run at the times you set. Pause or stop them from Notifications.',
        ],
      },
      {
        title: 'Who runs it',
        walkthrough: 'Inngest runs them; trigger.dev stands by as the backup. The platform team manages both.',
        steps: [
          'Inngest is the main runner. trigger.dev is ready as the backup if Inngest is ever down.',
          'Switching between them is done by the platform team. Your jobs keep their schedule either way.',
        ],
      },
      {
        title: 'Where to check',
        walkthrough: 'Results and anything that needs you show up in Notifications (the STS button, top right).',
        steps: [
          'Open Notifications (the STS button, top right) to see scheduled jobs, run one now, pause or stop it.',
          'If the Job runner card here says jobs are paused, the platform team is on it. Nothing to do on your side.',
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
