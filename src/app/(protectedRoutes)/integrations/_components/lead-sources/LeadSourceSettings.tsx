'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useState, useTransition } from 'react'
import { Activity, CalendarDays, KeyRound, Link2, MapPin, Webhook } from 'lucide-react'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import type { FeatureCard } from '@/components/ui/dev-tool-landing-page'
import {
  clearSerperApiKey,
  connectFathom,
  disconnectCallIntelProvider,
  saveCalendarEventFilter,
  saveGoogleOAuthApp,
  saveSerperApiKey,
} from '@/actions/callIntel'
import type { LeadConnectionSettings } from '@/lib/leads/leadConnectionSettings'
import type { IntegrationSetupLink } from '@/lib/integrations/setupLinks'
import { leadSourceGuide, leadSourcePrompts, type LeadSourceKind } from '@/lib/integrations/leadSourceGuides'
import { guardAction } from '@/lib/clientActionErrors'
import {
  IntegrationLanding,
  LandingField,
  landingButton,
  landingFieldClass,
  landingHeaderAction,
  toPromptTabs,
  useAppOrigin,
} from '../IntegrationLanding'

/**
 * Integrations → Fathom, Serper and Google OAuth, each on the shared integration page: the
 * walkthrough and steps up top, then three cards that hold the form and its actions.
 */

type Setup = { links: IntegrationSetupLink[]; note?: string } | null

function useRun() {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const run = (action: () => Promise<{ ok: boolean; error?: string }>, okMessage: string, after?: () => void) =>
    startTransition(
      guardAction(async () => {
        const res = await action()
        if (res.ok) {
          toast.success(okMessage)
          after?.()
          router.refresh()
        } else toast.error(res.error || 'That didn’t work. Try again.')
      }),
    )
  return { pending, run, startTransition, router }
}

/** The walkthrough, prompts and frame for one lead source; the page passes its three cards. */
function LeadSourceLanding({
  kind,
  connected,
  features,
  setup,
}: {
  kind: LeadSourceKind
  connected: boolean
  features: FeatureCard[]
  setup: Setup
}) {
  const appBaseUrl = useAppOrigin()
  const context = useMemo(() => ({ url: '', appBaseUrl }), [appBaseUrl])
  const guide = leadSourceGuide(kind, context)
  const promptTabsByStep = useMemo(() => toPromptTabs(leadSourcePrompts(kind, context)), [context, kind])

  return (
    <IntegrationLanding
      label={guide.label}
      backLabel="All connectors"
      headerAction={
        <Link href="/lead/import" className={landingHeaderAction}>
          Lead → Import
        </Link>
      }
      badge={`${guide.label} integration`}
      heroDescription={guide.heroDescription}
      explanations={{
        1: guide.stages.install.walkthrough,
        2: guide.stages.connect.walkthrough,
        3: guide.stages.test.walkthrough,
      }}
      promptTabsByStep={promptTabsByStep}
      defaultPromptTab="universal"
      defaultStep={connected ? 3 : 1}
      featuresDescription={guide.featuresDescription}
      features={features}
      setup={setup}
    />
  )
}

const GLOW = {
  emerald: 'group-hover:shadow-[0_0_30px_-5px_rgba(52,211,153,0.15)]',
  amber: 'group-hover:shadow-[0_0_30px_-5px_rgba(251,191,36,0.15)]',
  rose: 'group-hover:shadow-[0_0_30px_-5px_rgba(251,113,133,0.15)]',
}

/* -------------------------------------------------------------------------- */

export function FathomSettings({ fathomOk, setup }: Pick<LeadConnectionSettings, 'fathomOk'> & { setup: Setup }) {
  const { pending, run } = useRun()
  const [key, setKey] = useState('')
  const appBaseUrl = useAppOrigin()

  const connect = () => {
    if (!key.trim()) {
      toast.error('Paste your Fathom API key first.')
      return
    }
    run(() => connectFathom(key), 'Fathom connected', () => setKey(''))
  }

  const features: FeatureCard[] = [
    {
      id: 'calls',
      title: 'How calls come in',
      description:
        'New calls arrive by themselves when they end, through a webhook STS adds to your Fathom. A nightly backup pulls the last 3 days. Older calls: Lead → Import → Fathom.',
      icon: Webhook,
      accent: 'text-emerald-400',
      glow: GLOW.emerald,
      proof: {
        label: 'Webhook',
        lines: [
          { text: 'event: meeting ended', dim: true },
          { text: `POST ${appBaseUrl}/api/webhooks/fathom`, dim: false },
          { text: 'backup: nightly · last 3 days', dim: true },
        ],
      },
    },
    {
      id: 'auth',
      title: 'Fathom API key',
      description: 'Make it in Fathom → Settings → API Access. STS stores it on the connection. Never put it in the copied steps.',
      icon: KeyRound,
      accent: 'text-amber-400',
      glow: GLOW.amber,
      proof: {
        label: 'Auth contract',
        lines: [
          { text: 'header: X-Api-Key', dim: true },
          { text: 'Fathom API key', dim: false },
          { text: fathomOk ? 'mode: saved' : 'mode: none until pasted', dim: true },
        ],
      },
      extra: fathomOk ? (
        <p className="mt-5 text-xs text-zinc-500">The key is already stored on this connection.</p>
      ) : (
        <input
          className={`mt-5 ${landingFieldClass}`}
          type="password"
          placeholder="Fathom API key"
          value={key}
          onChange={(event) => setKey(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && connect()}
          autoComplete="off"
          aria-label="Fathom API key"
        />
      ),
    },
    {
      id: 'connect',
      title: fathomOk ? 'Connection live' : 'Connect this workspace',
      description: fathomOk
        ? 'Fathom is connected. Each recorded call becomes a lead with its summary.'
        : 'Paste the key above, then Connect. STS checks it and adds the webhook for you.',
      icon: Activity,
      accent: 'text-rose-400',
      glow: GLOW.rose,
      proof: {
        label: 'What comes in',
        lines: [
          { text: 'Lead → Import → Fathom', dim: false },
          { text: 'one lead per call', dim: true },
          { text: 'summary, attendees, recording link', dim: true },
        ],
      },
      extra: (
        <div className="mt-5 flex flex-wrap gap-2">
          {fathomOk ? (
            <>
              <Link href="/lead/import" className={landingButton.light}>
                Bring in calls
              </Link>
              <button
                type="button"
                disabled={pending}
                onClick={() => run(() => disconnectCallIntelProvider('FATHOM'), 'Fathom disconnected')}
                className={landingButton.danger}
              >
                Disconnect
              </button>
            </>
          ) : (
            <button type="button" disabled={pending || !key.trim()} onClick={connect} className={landingButton.primary}>
              {pending ? 'Connecting…' : 'Connect Fathom'}
            </button>
          )}
        </div>
      ),
    },
  ]

  return <LeadSourceLanding kind="fathom" connected={fathomOk} features={features} setup={setup} />
}

/* -------------------------------------------------------------------------- */

export function SerperSettings({
  serperConfigured,
  hasUserSerperKey,
  setup,
}: Pick<LeadConnectionSettings, 'serperConfigured' | 'hasUserSerperKey'> & { setup: Setup }) {
  const { pending, run } = useRun()
  const [key, setKey] = useState('')
  const keyStatus = hasUserSerperKey ? 'saved here' : serperConfigured ? 'from server env' : 'not set'

  const save = () => {
    if (!key.trim()) {
      toast.error('Paste your Serper API key first.')
      return
    }
    run(() => saveSerperApiKey(key), 'Serper key saved', () => setKey(''))
  }

  const features: FeatureCard[] = [
    {
      id: 'search',
      title: 'Google Maps search',
      description: 'Runs the daily 10 and Find on Lead → Import: businesses come in with name, phone, website, address and rating.',
      icon: MapPin,
      accent: 'text-emerald-400',
      glow: GLOW.emerald,
      proof: {
        label: 'Expected endpoint',
        lines: [
          { text: 'kind: serper', dim: true },
          { text: 'POST https://google.serper.dev/maps', dim: false },
          { text: serperConfigured ? 'status: connected' : 'status: not connected', dim: true },
        ],
      },
    },
    {
      id: 'auth',
      title: 'Serper API key',
      description: 'Copy it from serper.dev → API keys. STS stores it on your account. Never put it in the copied steps.',
      icon: KeyRound,
      accent: 'text-amber-400',
      glow: GLOW.amber,
      proof: {
        label: 'Auth contract',
        lines: [
          { text: 'header: X-API-KEY', dim: true },
          { text: 'Serper API key', dim: false },
          { text: `key: ${keyStatus}`, dim: true },
        ],
      },
      extra: (
        <input
          className={`mt-5 ${landingFieldClass}`}
          type="password"
          placeholder={hasUserSerperKey ? 'Saved · paste only to replace' : 'Serper API key'}
          value={key}
          onChange={(event) => setKey(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && save()}
          autoComplete="off"
          aria-label="Serper API key"
        />
      ),
    },
    {
      id: 'connect',
      title: serperConfigured ? 'Search live' : 'Connect this workspace',
      description: serperConfigured
        ? `Maps search is on (key ${keyStatus}). Find businesses from Lead → Import → Google Maps.`
        : 'Paste the key above, then Save. Maps search turns on right away.',
      icon: Activity,
      accent: 'text-rose-400',
      glow: GLOW.rose,
      proof: {
        label: 'What comes in',
        lines: [
          { text: 'Lead → Import → Google Maps', dim: false },
          { text: 'name, phone, website', dim: true },
          { text: 'address, rating, reviews', dim: true },
        ],
      },
      extra: (
        <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" disabled={pending || !key.trim()} onClick={save} className={landingButton.primary}>
            {pending ? 'Saving…' : 'Save key'}
          </button>
          {hasUserSerperKey ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => clearSerperApiKey(), 'Serper key cleared')}
              className={landingButton.danger}
            >
              Clear
            </button>
          ) : null}
          {serperConfigured ? (
            <Link href="/lead/import" className={landingButton.light}>
              Find leads
            </Link>
          ) : null}
        </div>
      ),
    },
  ]

  return <LeadSourceLanding kind="serper" connected={serperConfigured} features={features} setup={setup} />
}

/* -------------------------------------------------------------------------- */

export function GoogleSettings(
  props: Pick<
    LeadConnectionSettings,
    'googleOAuthConfigured' | 'hasUserGoogleOAuth' | 'gcalOk' | 'gcalNeedsReconnect' | 'calendarFilterMode' | 'calendarKeyword'
  > & { setup: Setup },
) {
  const { pending, run, startTransition, router } = useRun()
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [filterMode, setFilterMode] = useState<'ALL' | 'KEYWORD'>(props.calendarFilterMode)
  const [filterKeyword, setFilterKeyword] = useState(props.calendarKeyword)
  const appBaseUrl = useAppOrigin()
  const calendarLinked = props.gcalOk && !props.gcalNeedsReconnect
  const keep = props.hasUserGoogleOAuth || props.googleOAuthConfigured
  const clientStatus = props.hasUserGoogleOAuth ? 'saved here' : props.googleOAuthConfigured ? 'from server env' : 'not set'
  const calendarStatus = calendarLinked ? 'linked' : props.gcalNeedsReconnect ? 'needs reconnect' : 'not linked'

  const saveOAuth = () => {
    if (!clientId.trim() || !clientSecret.trim()) {
      toast.error('Paste both the Client ID and the secret.')
      return
    }
    startTransition(
      guardAction(async () => {
        const res = await saveGoogleOAuthApp({ clientId, clientSecret })
        if (!res.ok) {
          toast.error(res.error || 'Failed')
          return
        }
        setClientId('')
        setClientSecret('')
        if (res.data?.requiresCalendarReconnect) toast.warning('Your Google client changed, so connect your calendar again.')
        else toast.success('Google sign-in saved')
        router.refresh()
      }),
    )
  }

  const features: FeatureCard[] = [
    {
      id: 'client',
      title: 'OAuth client',
      description:
        'A Web application client from Google Cloud. Refresh tokens are tied to this Client ID, so saving a different one means connecting the calendar again.',
      icon: Link2,
      accent: 'text-emerald-400',
      glow: GLOW.emerald,
      proof: {
        label: 'Redirect URI',
        lines: [
          { text: `client: ${clientStatus}`, dim: true },
          { text: `${appBaseUrl}/api/integrations/google-calendar/callback`, dim: false },
          { text: 'scopes: calendar, calendar.events, drive.file', dim: true },
        ],
      },
      extra: (
        <div className="mt-5 max-w-md space-y-3">
          <LandingField label="Client ID" htmlFor="g-client-id">
            <input
              id="g-client-id"
              className={landingFieldClass}
              placeholder={keep ? 'Saved · paste only to replace' : 'xxxx.apps.googleusercontent.com'}
              value={clientId}
              onChange={(event) => setClientId(event.target.value)}
              autoComplete="off"
            />
          </LandingField>
          <LandingField label="Client secret" htmlFor="g-client-secret">
            <input
              id="g-client-secret"
              type="password"
              className={landingFieldClass}
              placeholder={keep ? 'Saved · paste only to replace' : 'Client secret'}
              value={clientSecret}
              onChange={(event) => setClientSecret(event.target.value)}
              autoComplete="off"
            />
          </LandingField>
          <button
            type="button"
            disabled={pending || !clientId.trim() || !clientSecret.trim()}
            onClick={saveOAuth}
            className={landingButton.primary}
          >
            Save OAuth
          </button>
        </div>
      ),
    },
    {
      id: 'calendar',
      title: calendarLinked ? 'Calendar linked' : 'Connect your calendar',
      description:
        'Sign in with Google to let STS read your calendar and add Meet links to calls with leads. While the consent screen is in Testing, Google ends the link after about 7 days; publish it to Production to keep it.',
      icon: CalendarDays,
      accent: 'text-amber-400',
      glow: GLOW.amber,
      proof: {
        label: 'Calendar',
        lines: [
          { text: 'provider: google', dim: true },
          { text: `calendar: ${calendarStatus}`, dim: false },
          { text: 'meet: added to booked calls', dim: true },
        ],
      },
      extra: props.googleOAuthConfigured ? (
        <div className="mt-5 flex flex-wrap gap-2">
          <Link href="/api/integrations/google-calendar/connect" className={landingButton.light}>
            {calendarLinked || props.gcalNeedsReconnect ? 'Reconnect Calendar' : 'Connect Calendar'}
          </Link>
        </div>
      ) : (
        <p className="mt-5 text-xs text-zinc-500">Save the OAuth client first.</p>
      ),
    },
    {
      id: 'meetings',
      title: 'Meeting options',
      description: 'Which Google Calendar events show on the lead calendar: all of them, or only those matching a keyword such as [Sales].',
      icon: Activity,
      accent: 'text-rose-400',
      glow: GLOW.rose,
      proof: {
        label: 'Event filter',
        lines: [
          { text: `mode: ${filterMode === 'ALL' ? 'all events' : 'keyword'}`, dim: false },
          { text: filterMode === 'KEYWORD' ? `keyword: ${filterKeyword || '—'}` : 'keyword: none', dim: true },
          { text: 'shown on: Lead → Calendar', dim: true },
        ],
      },
      extra: (
        <div className="mt-5 max-w-md space-y-3">
          <div role="radiogroup" aria-label="Which events to include" className="inline-flex gap-0.5 rounded-md bg-zinc-900/60 p-0.5">
            {(
              [
                ['ALL', 'All events'],
                ['KEYWORD', 'Keyword filter'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={filterMode === mode}
                onClick={() => setFilterMode(mode)}
                className={cn(
                  'rounded px-2.5 py-1 text-xs transition-colors',
                  filterMode === mode ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {filterMode === 'KEYWORD' ? (
            <input
              className={landingFieldClass}
              value={filterKeyword}
              onChange={(event) => setFilterKeyword(event.target.value)}
              placeholder="[Sales]"
              aria-label="Keyword"
            />
          ) : null}
          <div>
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                run(
                  () => saveCalendarEventFilter({ calendarFilterMode: filterMode, calendarKeyword: filterKeyword }),
                  'Meeting options saved',
                )
              }
              className={landingButton.secondary}
            >
              Save options
            </button>
          </div>
        </div>
      ),
    },
  ]

  return <LeadSourceLanding kind="google" connected={calendarLinked} features={features} setup={props.setup} />
}
