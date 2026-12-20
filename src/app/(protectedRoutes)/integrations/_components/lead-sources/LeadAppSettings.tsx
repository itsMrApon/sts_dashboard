'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useState, useTransition } from 'react'
import { Activity, KeyRound, Link2 } from 'lucide-react'
import { disconnectLeadApp, saveLeadAppConnection } from '@/actions/leadApps'
import type { FeatureCard } from '@/components/ui/dev-tool-landing-page'
import { guardAction } from '@/lib/clientActionErrors'
import type { IntegrationSetupLink } from '@/lib/integrations/setupLinks'
import { leadSourcePrompts } from '@/lib/integrations/leadSourceGuides'
import { leadSourceGuide } from '@/lib/integrations/leadSourceGuides'
import { LEAD_APP_INFO, type LeadAppKind, type LeadAppSecretField } from '@/lib/leads/import/leadAppInfo'
import { toast } from '@/lib/toast'
import {
  IntegrationLanding,
  LandingField,
  landingButton,
  landingFieldClass,
  landingHeaderAction,
  toPromptTabs,
  useAppOrigin,
} from '../IntegrationLanding'

/** Where each app's contacts are read from, for the "Expected endpoint" panel. */
const ENDPOINT: Record<LeadAppKind, string> = {
  twenty: '/rest/people',
  listmonk: '/api/subscribers',
  mautic: '/api/contacts',
}

const AUTH_LINE: Record<LeadAppKind, string> = {
  twenty: 'header: Authorization: Bearer',
  listmonk: 'header: Authorization: Basic (user:token)',
  mautic: 'header: Authorization: Basic (user:password)',
}

/**
 * Integrations → Twenty, listmonk or Mautic, on the shared integration page: the walkthrough and
 * prompts up top, then the address, the key (or login) and Connect as three cards. Saving checks
 * them with one small read first, so a saved connection is one that works. Importing is on Lead → Import.
 */
export function LeadAppSettings({
  kind,
  connectedUrl,
  setup,
}: {
  kind: LeadAppKind
  connectedUrl: string | null
  setup: { links: IntegrationSetupLink[]; note?: string } | null
}) {
  const info = LEAD_APP_INFO[kind]
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [url, setUrl] = useState(connectedUrl ?? '')
  const [values, setValues] = useState<Partial<Record<LeadAppSecretField['name'], string>>>({})
  const connected = Boolean(connectedUrl)
  const appBaseUrl = useAppOrigin()

  const context = useMemo(() => ({ url: url.trim() || info.urlPlaceholder, appBaseUrl }), [appBaseUrl, info.urlPlaceholder, url])
  const guide = leadSourceGuide(kind, context)
  const promptTabsByStep = useMemo(() => toPromptTabs(leadSourcePrompts(kind, context)), [context, kind])

  const save = () =>
    startTransition(
      guardAction(async () => {
        const res = await saveLeadAppConnection({ kind, url, ...values })
        if (!res.ok) {
          toast.error(res.error)
          return
        }
        const total = res.data.total
        toast.success(`${info.label} ${connected ? 'saved' : 'connected'}`, {
          description:
            total === null
              ? 'Import its contacts from Lead → Import.'
              : `${total.toLocaleString('en-US')} contacts ready to import from Lead → Import.`,
          action: { label: 'Open Lead → Import', onClick: () => router.push('/lead/import') },
        })
        setValues({})
        router.refresh()
      }),
    )

  const disconnect = () =>
    startTransition(
      guardAction(async () => {
        const res = await disconnectLeadApp(kind)
        if (!res.ok) {
          toast.error(res.error)
          return
        }
        toast.success(`${info.label} disconnected`, { description: 'Leads already imported stay in your list.' })
        setUrl('')
        router.refresh()
      }),
    )

  const shownUrl = (url.trim() || info.urlPlaceholder).replace(/\/$/, '')

  const features: FeatureCard[] = [
    {
      id: 'url',
      title: 'App URL',
      description: `The address you open ${info.label} at. A localhost address only works when STS runs on the same machine.`,
      icon: Link2,
      accent: 'text-emerald-400',
      glow: 'group-hover:shadow-[0_0_30px_-5px_rgba(52,211,153,0.15)]',
      proof: {
        label: 'Expected endpoint',
        lines: [
          { text: `kind: ${kind}`, dim: true },
          { text: `GET ${shownUrl}${ENDPOINT[kind]}`, dim: false },
          { text: connected ? 'status: connected' : 'status: not connected', dim: true },
        ],
      },
      extra: (
        <input
          id={`${kind}-url`}
          className={`mt-5 ${landingFieldClass}`}
          inputMode="url"
          placeholder={info.urlPlaceholder}
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          autoComplete="off"
          aria-label={`${info.label} address`}
        />
      ),
    },
    {
      id: 'auth',
      title: info.fields.length > 1 ? info.fields.map((field) => field.label).join(' + ') : info.fields[0].label,
      description: `${info.help} STS stores it on the connection. Never put it in the copied prompts.`,
      icon: KeyRound,
      accent: 'text-amber-400',
      glow: 'group-hover:shadow-[0_0_30px_-5px_rgba(251,191,36,0.15)]',
      proof: {
        label: 'Auth contract',
        lines: [
          { text: AUTH_LINE[kind], dim: true },
          { text: info.fields.map((field) => field.label).join(' + '), dim: false },
          { text: connected ? 'mode: saved' : 'mode: none until pasted', dim: true },
        ],
      },
      extra: (
        <div className="mt-5 max-w-md space-y-3">
          {info.fields.map((field) => (
            <LandingField key={field.name} label={field.label} htmlFor={`${kind}-${field.name}`}>
              <input
                id={`${kind}-${field.name}`}
                className={landingFieldClass}
                type={field.secret ? 'password' : 'text'}
                placeholder={connected ? 'Saved · leave blank to keep it' : field.placeholder}
                value={values[field.name] ?? ''}
                onChange={(event) => setValues((current) => ({ ...current, [field.name]: event.target.value }))}
                autoComplete="off"
              />
            </LandingField>
          ))}
        </div>
      ),
    },
    {
      id: 'connect',
      title: connected ? 'Connection live' : 'Connect this workspace',
      description: connected
        ? `${info.label} is connected. ${info.imports} Import them from Lead → Import.`
        : `Paste the address and ${info.fields.map((field) => field.label.toLowerCase()).join(' and ')} above, then Connect. STS checks them with one small read before it saves.`,
      icon: Activity,
      accent: 'text-rose-400',
      glow: 'group-hover:shadow-[0_0_30px_-5px_rgba(251,113,133,0.15)]',
      proof: {
        label: 'What comes in',
        lines: [
          { text: `Lead → Import → ${info.label}`, dim: false },
          { text: 'name, email, phone, company', dim: true },
          { text: 'position, website, address, notes', dim: true },
        ],
      },
      extra: (
        <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" disabled={pending || !url.trim()} onClick={save} className={landingButton.primary}>
            {pending ? 'Checking…' : connected ? 'Save' : `Connect ${info.label}`}
          </button>
          {connected ? (
            <>
              <button type="button" disabled={pending} onClick={disconnect} className={landingButton.danger}>
                Disconnect
              </button>
              <Link href="/lead/import" className={landingButton.light}>
                Import contacts
              </Link>
            </>
          ) : null}
        </div>
      ),
    },
  ]

  return (
    <IntegrationLanding
      label={info.label}
      backLabel="All partners"
      headerAction={
        <Link href="/lead/import" className={landingHeaderAction}>
          Lead → Import
        </Link>
      }
      badge={`${info.label} integration`}
      heroDescription={guide.heroDescription}
      explanations={{
        1: guide.stages.install.walkthrough,
        2: guide.stages.connect.walkthrough,
        3: guide.stages.test.walkthrough,
      }}
      promptTabsByStep={promptTabsByStep}
      defaultStep={connected ? 3 : 1}
      featuresDescription={guide.featuresDescription}
      features={features}
      setup={setup}
    />
  )
}
