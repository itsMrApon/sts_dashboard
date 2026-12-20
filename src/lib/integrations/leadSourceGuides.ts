import type { PromptTabId } from '@/components/ui/dev-tool-landing-page'

/**
 * Words and prompts for the lead-source integration pages (Integrations → Lead sources), in the same
 * shape as the partner pages: a three-step walkthrough, and for each step what to paste into an AI
 * agent or a terminal. Self-hosted apps (Twenty, listmonk, Mautic) get Cursor/Claude/CLI/Universal
 * prompts that install and check them; hosted ones (Fathom, Serper, Google) get plain steps and a
 * terminal check, since there's nothing to install.
 */

export type LeadSourceKind = 'twenty' | 'listmonk' | 'mautic' | 'fathom' | 'serper' | 'google'
export type LeadSourceStage = 'install' | 'connect' | 'test'

export type LeadSourcePrompt = { id: PromptTabId; label: string; fileName: string; text: string }

type StageGuide = {
  /** One line beside the step number in the walkthrough. */
  walkthrough: string
  /** What an AI agent should do, as numbered steps. */
  agentSteps: string[]
  /** The same step as shell commands, when there are any. */
  script?: string
}

type Guide = {
  label: string
  /** Installed on the creator's own server: they get agent prompts for every step. */
  selfHosted: boolean
  heroDescription: string
  featuresDescription: string
  stages: Record<LeadSourceStage, StageGuide>
}

type Context = {
  /** The app's address as typed on the page, or its placeholder. */
  url: string
  /** This STS app's origin, for redirect addresses. */
  appBaseUrl: string
}

const STAGE_TITLE: Record<LeadSourceStage, string> = { install: 'Install', connect: 'Connect', test: 'Test' }

function guides({ url, appBaseUrl }: Context): Record<LeadSourceKind, Guide> {
  const redirect = `${appBaseUrl.replace(/\/$/, '')}/api/integrations/google-calendar/callback`
  return {
    twenty: {
      label: 'Twenty',
      selfHosted: true,
      heroDescription:
        'Click a walkthrough step, then copy Cursor, Claude, CLI, or Universal. Step 1 runs Twenty. Step 2 pastes its address + API key into Engineered for constraints. Step 3 imports your people from Lead → Import.',
      featuresDescription:
        'STS reads people from Twenty’s REST API (/rest/people) with your API key as a Bearer token. Nothing is written back to Twenty.',
      stages: {
        install: {
          walkthrough: 'Run Twenty on your server with Docker Compose. Copy a prompt from the preview — skip the docs.',
          agentSteps: [
            'Check Docker and Docker Compose are installed; install them if not.',
            'Follow the Docker Compose guide at https://twenty.com/developers (self-hosting) to start Twenty in ~/twenty.',
            'Twenty uses port 3000 by default. If something else already uses 3000 (STS often does), change the port in .env first.',
            'Wait until the web app answers, open it, and create the first workspace user.',
            'Print the address you open Twenty at. Do not create an API key yet.',
          ],
          script: [
            '# Twenty: self-host with Docker Compose (twenty.com/developers)',
            'mkdir -p ~/twenty && cd ~/twenty',
            'curl -o .env https://raw.githubusercontent.com/twentyhq/twenty/refs/heads/main/packages/twenty-docker/.env.example',
            'curl -o docker-compose.yml https://raw.githubusercontent.com/twentyhq/twenty/refs/heads/main/packages/twenty-docker/docker-compose.yml',
            '# Set APP_SECRET (openssl rand -base64 32) and SERVER_URL in .env',
            'docker compose up -d',
            'docker compose ps',
          ].join('\n'),
        },
        connect: {
          walkthrough:
            'Make an API key in Twenty (Settings → APIs & Webhooks), then paste the address and key into Engineered for constraints and Connect.',
          agentSteps: [
            `Check Twenty answers at ${url}.`,
            'Tell the creator to open Settings → APIs & Webhooks → Create API key in Twenty and copy the key. Never paste the key into this chat.',
            'Tell them to paste the address and the key into the Twenty page in STS (Engineered for constraints) and press Connect.',
            'STS checks the key with one small read before it saves.',
          ],
          script: [
            '# Check the key works before you paste it into STS',
            `export TWENTY_URL="${url}"`,
            'export TWENTY_API_KEY="paste-your-key"',
            'curl -s -H "Authorization: Bearer $TWENTY_API_KEY" "$TWENTY_URL/rest/people?limit=1"',
          ].join('\n'),
        },
        test: {
          walkthrough: 'Open Lead → Import → Twenty and import. People come in with their company, job title, email and phone.',
          agentSteps: [
            'Tell the creator to open Lead → Import in STS and press Twenty.',
            'They match the columns once (they map themselves), then import.',
            'If nothing comes back, check that the API key’s role can read People.',
          ],
          script: [
            '# How many people STS will import',
            'curl -s -H "Authorization: Bearer $TWENTY_API_KEY" "$TWENTY_URL/rest/people?limit=1" | head -c 400',
          ].join('\n'),
        },
      },
    },
    listmonk: {
      label: 'listmonk',
      selfHosted: true,
      heroDescription:
        'Click a walkthrough step, then copy Cursor, Claude, CLI, or Universal. Step 1 runs listmonk. Step 2 pastes its address + API user into Engineered for constraints. Step 3 imports your subscribers from Lead → Import.',
      featuresDescription:
        'STS reads subscribers from listmonk’s API (/api/subscribers) with an API user and token over basic auth. Blocklisted subscribers are left out.',
      stages: {
        install: {
          walkthrough: 'Run listmonk on your server with Docker. Copy a prompt from the preview — skip the docs.',
          agentSteps: [
            'Check Docker and Docker Compose are installed; install them if not.',
            'Download listmonk’s docker-compose.yml into ~/listmonk and start it (https://listmonk.app/docs/installation/).',
            'Wait until http://localhost:9000 answers, then create the admin user in the browser.',
            'Print the address you open listmonk at. Do not create an API user yet.',
          ],
          script: [
            '# listmonk: Docker (listmonk.app/docs/installation)',
            'mkdir -p ~/listmonk && cd ~/listmonk',
            'curl -LO https://github.com/knadh/listmonk/raw/master/docker-compose.yml',
            'docker compose up -d',
            '# Open http://localhost:9000 and create the admin user',
          ].join('\n'),
        },
        connect: {
          walkthrough:
            'Make an API user in listmonk (Admin → Users → New → type API), then paste the address, username and token into Engineered for constraints.',
          agentSteps: [
            `Check listmonk answers at ${url}.`,
            'Tell the creator to open Admin → Users → New in listmonk, choose type “API”, and copy the token it shows once. Never paste it into this chat.',
            'Tell them to paste the address, the API username and the token into the listmonk page in STS and press Connect.',
          ],
          script: [
            '# Check the API user works before you paste it into STS',
            `export LISTMONK_URL="${url}"`,
            'export LISTMONK_USER="api-user" LISTMONK_TOKEN="paste-your-token"',
            'curl -s -u "$LISTMONK_USER:$LISTMONK_TOKEN" "$LISTMONK_URL/api/subscribers?per_page=1"',
          ].join('\n'),
        },
        test: {
          walkthrough: 'Open Lead → Import → listmonk and import. Subscribers come in with the lists they’re on.',
          agentSteps: [
            'Tell the creator to open Lead → Import in STS and press listmonk.',
            'They match the columns once, then import. Blocklisted subscribers are skipped.',
          ],
          script: [
            '# How many subscribers STS will import',
            'curl -s -u "$LISTMONK_USER:$LISTMONK_TOKEN" "$LISTMONK_URL/api/subscribers?per_page=1" | head -c 400',
          ].join('\n'),
        },
      },
    },
    mautic: {
      label: 'Mautic',
      selfHosted: true,
      heroDescription:
        'Click a walkthrough step, then copy Cursor, Claude, CLI, or Universal. Step 1 runs Mautic. Step 2 turns on its API and pastes a login into Engineered for constraints. Step 3 imports your contacts from Lead → Import.',
      featuresDescription:
        'STS reads known contacts from Mautic’s API (/api/contacts) with HTTP basic auth. Anonymous visitors are left out.',
      stages: {
        install: {
          walkthrough: 'Run Mautic on your server with Docker. Copy a prompt from the preview — skip the docs.',
          agentSteps: [
            'Check Docker and Docker Compose are installed; install them if not.',
            'Clone https://github.com/mautic/docker-mautic and start its basic example with Docker Compose.',
            'Open the port printed by `docker compose ps` and finish the Mautic installer (database is already set).',
            'Print the address you open Mautic at.',
          ],
          script: [
            '# Mautic: Docker (github.com/mautic/docker-mautic)',
            'git clone https://github.com/mautic/docker-mautic.git ~/mautic',
            'cd ~/mautic/examples/basic',
            'docker compose up -d',
            'docker compose ps',
          ].join('\n'),
        },
        connect: {
          walkthrough:
            'Turn on the API and HTTP basic auth (Settings → Configuration → API Settings), then paste the address and a login into Engineered for constraints.',
          agentSteps: [
            `Check Mautic answers at ${url}.`,
            'Tell the creator to open Settings → Configuration → API Settings in Mautic and turn on both “API enabled” and “Enable HTTP basic auth”, then save.',
            'Tell them to paste the address and the username and password of a user that can view contacts into the Mautic page in STS and press Connect.',
          ],
          script: [
            '# Check the login works before you paste it into STS',
            `export MAUTIC_URL="${url}"`,
            'export MAUTIC_USER="your-user" MAUTIC_PASSWORD="your-password"',
            'curl -s -u "$MAUTIC_USER:$MAUTIC_PASSWORD" "$MAUTIC_URL/api/contacts?limit=1"',
          ].join('\n'),
        },
        test: {
          walkthrough: 'Open Lead → Import → Mautic and import. Known contacts come in with company, position and address.',
          agentSteps: [
            'Tell the creator to open Lead → Import in STS and press Mautic.',
            'They match the columns once, then import.',
            'A 401 means basic auth is still off in API Settings.',
          ],
          script: [
            '# How many contacts STS will import',
            'curl -s -u "$MAUTIC_USER:$MAUTIC_PASSWORD" "$MAUTIC_URL/api/contacts?limit=1" | head -c 400',
          ].join('\n'),
        },
      },
    },
    fathom: {
      label: 'Fathom',
      selfHosted: false,
      heroDescription:
        'Click a walkthrough step, then copy the steps. Step 1 makes a Fathom API key. Step 2 pastes it into Engineered for constraints. Step 3 brings your recent calls in from Lead → Import.',
      featuresDescription:
        'STS reads your meetings from the Fathom API with your key (X-Api-Key) and sets up a webhook, so each call comes in when it ends.',
      stages: {
        install: {
          walkthrough: 'Open Fathom → Settings → API Access and make an API key.',
          agentSteps: [
            'Sign in at https://fathom.video.',
            'Open Settings → API Access (fathom.video/customize).',
            'Create an API key and copy it.',
          ],
        },
        connect: {
          walkthrough: 'Paste the key into Engineered for constraints, then Connect. STS adds the webhook for you.',
          agentSteps: [
            'Paste the key into the Fathom page in STS (Engineered for constraints).',
            'Press Connect. STS checks the key and registers a webhook, so new calls arrive when they end.',
          ],
          script: [
            '# Check the key works before you paste it into STS',
            'export FATHOM_API_KEY="paste-your-key"',
            'curl -s -H "X-Api-Key: $FATHOM_API_KEY" https://api.fathom.ai/external/v1/meetings | head -c 400',
          ].join('\n'),
        },
        test: {
          walkthrough: 'Open Lead → Import → Fathom to bring in older calls. New calls arrive on their own.',
          agentSteps: [
            'Open Lead → Import in STS and press Fathom.',
            'Pick how far back to look (7 days, a month, 3 months) and bring the calls in.',
            'Each call becomes a lead with its summary; a nightly backup pulls the last 3 days.',
          ],
          script: [
            '# Your latest meetings, as STS sees them',
            'curl -s -H "X-Api-Key: $FATHOM_API_KEY" https://api.fathom.ai/external/v1/meetings | head -c 800',
          ].join('\n'),
        },
      },
    },
    serper: {
      label: 'Serper',
      selfHosted: false,
      heroDescription:
        'Click a walkthrough step, then copy the steps. Step 1 makes a Serper key. Step 2 saves it in Engineered for constraints. Step 3 finds businesses on Google Maps from Lead → Import.',
      featuresDescription:
        'STS searches Google Maps through Serper (google.serper.dev/maps) with your key as X-API-KEY. It runs the daily 10 and Find.',
      stages: {
        install: {
          walkthrough: 'Sign up at serper.dev (2,500 free searches) and copy your API key.',
          agentSteps: ['Sign up at https://serper.dev/signup.', 'Open https://serper.dev/api-keys and copy your key.'],
        },
        connect: {
          walkthrough: 'Paste the key into Engineered for constraints and Save.',
          agentSteps: ['Paste the key into the Serper page in STS (Engineered for constraints).', 'Press Save.'],
          script: [
            '# Check the key works before you paste it into STS',
            'export SERPER_API_KEY="paste-your-key"',
            "curl -s https://google.serper.dev/maps -H \"X-API-KEY: $SERPER_API_KEY\" -H 'Content-Type: application/json' -d '{\"q\":\"coffee shop\"}' | head -c 400",
          ].join('\n'),
        },
        test: {
          walkthrough: 'Open Lead → Import → Google Maps, pick a place and a kind of business, and find leads.',
          agentSteps: [
            'Open Lead → Import in STS and press Google Maps.',
            'Type where (a city or area) and what (a kind of business), then search.',
            'Businesses come in with name, phone, website, address and rating.',
          ],
          script: [
            '# One Maps search, the way STS runs it',
            "curl -s https://google.serper.dev/maps -H \"X-API-KEY: $SERPER_API_KEY\" -H 'Content-Type: application/json' -d '{\"q\":\"dentist\",\"location\":\"your city\"}' | head -c 800",
          ].join('\n'),
        },
      },
    },
    google: {
      label: 'Google OAuth',
      selfHosted: false,
      heroDescription:
        'Click a walkthrough step, then copy the steps. Step 1 makes a Google OAuth client. Step 2 saves it in Engineered for constraints. Step 3 links your calendar and checks Meet calls.',
      featuresDescription:
        'STS signs in with your own Google OAuth client to read your calendar and add Meet links to calls with leads. It only sees Drive files it creates.',
      stages: {
        install: {
          walkthrough: 'In Google Cloud, make an OAuth client (Web application) and add the redirect address below.',
          agentSteps: [
            'Open https://console.cloud.google.com/apis/credentials and pick or create a project.',
            'Set up the OAuth consent screen (External) and add yourself as a test user.',
            'Turn on the Google Calendar API and the Google Drive API.',
            'Create credentials → OAuth client ID → Web application.',
            `Add this authorized redirect URI: ${redirect}`,
            'Copy the Client ID and the Client secret.',
          ],
        },
        connect: {
          walkthrough: 'Paste the Client ID and secret into Engineered for constraints and Save, then Connect Calendar.',
          agentSteps: [
            'Paste the Client ID and the Client secret into the Google page in STS (Engineered for constraints) and press Save OAuth.',
            'Press Connect Calendar and allow access on Google’s screen.',
            'While the consent screen is in Testing, Google ends the connection after about 7 days; publish it to Production to keep it.',
          ],
        },
        test: {
          walkthrough: 'Check the calendar shows as linked, then choose which events reach the lead calendar.',
          agentSteps: [
            'The Calendar card should say “Calendar linked”.',
            'In Meeting options, show all events or only those with a keyword such as [Sales].',
            'Book a call with a lead and check it gets a Meet link.',
          ],
        },
      },
    },
  }
}

export function leadSourceGuide(kind: LeadSourceKind, context: Context) {
  return guides(context)[kind]
}

function agentPrompt(guide: Guide, stage: LeadSourceStage, intro: string): string {
  const steps = guide.stages[stage].agentSteps.map((step, index) => `${index + 1}. ${step}`)
  return [`# ${STAGE_TITLE[stage]} ${guide.label} for STS-AI`, '', intro, '', ...steps, '', 'Never paste API keys or passwords into chat.'].join(
    '\n',
  )
}

/** The prompt tabs for each walkthrough step (1 install, 2 connect, 3 test). */
export function leadSourcePrompts(kind: LeadSourceKind, context: Context): Record<number, LeadSourcePrompt[]> {
  const guide = guides(context)[kind]
  const stages: LeadSourceStage[] = ['install', 'connect', 'test']
  return Object.fromEntries(
    stages.map((stage, index) => {
      const script = guide.stages[stage].script
      const tabs: LeadSourcePrompt[] = guide.selfHosted
        ? [
            { id: 'cursor', label: 'Cursor', fileName: `${stage}-cursor.md`, text: agentPrompt(guide, stage, 'You are a Cursor agent on the creator’s server. Do this step, then report what you did.') },
            { id: 'claude', label: 'Claude', fileName: `${stage}-claude.md`, text: agentPrompt(guide, stage, 'You are Claude Code on the creator’s server. Do this step, then report what you did.') },
            ...(script ? [{ id: 'cli' as const, label: 'CLI', fileName: `${stage}.sh`, text: script }] : []),
            { id: 'universal', label: 'Universal', fileName: `${stage}-universal.md`, text: agentPrompt(guide, stage, 'Do this step for the creator, then report what you did.') },
          ]
        : [
            { id: 'universal', label: 'Steps', fileName: `${stage}.md`, text: agentPrompt(guide, stage, 'Do this in your browser.') },
            ...(script ? [{ id: 'cli' as const, label: 'CLI', fileName: `${stage}.sh`, text: script }] : []),
          ]
      return [index + 1, tabs]
    }),
  )
}
