'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition, type ReactNode } from 'react'
import { AtSign, MailCheck, Reply } from 'lucide-react'
import { toast } from '@/lib/toast'
import { Switch } from '@/components/ui/switch'
import type { FeatureCard } from '@/components/ui/dev-tool-landing-page'
import { SetupLinks } from '@/components/integrations/SetupLinks'
import { disconnectEmail, saveEmailConnection, sendTestEmail } from '@/actions/email'
import { SMTP_PROVIDERS, smtpProvider, type SmtpProviderId } from '@/lib/email/smtpProviders'
import { guardAction } from '@/lib/clientActionErrors'
import { cn } from '@/lib/utils'
import { CARD_GLOW, CardBody, CardHint, CardWarning, ChannelLanding } from './ChannelLanding'
import { LandingField, landingButton, landingFieldClass } from './IntegrationLanding'

type Connection = {
  provider: string
  host: string
  port: number
  secure: boolean
  username: string
  fromEmail: string
  fromName: string | null
  verifiedAt: string | null
  lastError: string | null
}

type Props = {
  ownerEmail: string
  platformFallback: boolean
  connection: Connection | null
  /** Replies by email (EmailReceiving), once connected. */
  receiving: ReactNode
}

const USES = ['Emails to leads from Messages', 'Form answers to you', 'Callback requests', 'Review requests to buyers', 'Project welcome emails and reminders', 'AI answers to project attendees’ replies']

/** Integrations → Email: the creator's own sending address, a test, and replies by email. */
export function EmailSettings({ ownerEmail, platformFallback, connection, receiving }: Props) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [form, setForm] = useState({
    provider: (connection?.provider ?? 'gmail') as SmtpProviderId,
    host: connection?.host ?? 'smtp.gmail.com',
    port: connection?.port ?? 465,
    secure: connection?.secure ?? true,
    username: connection?.username ?? ownerEmail,
    password: '',
    fromEmail: connection?.fromEmail ?? ownerEmail,
    fromName: connection?.fromName ?? '',
  })
  const provider = smtpProvider(form.provider)
  const [testTo, setTestTo] = useState(ownerEmail)
  // Resend sends through its API: only the key and the From address matter, the rest is fixed.
  const isResend = form.provider === 'resend'

  const pickProvider = (id: SmtpProviderId) => {
    const next = smtpProvider(id)
    setForm((current) => ({
      ...current,
      provider: id,
      host: next.host || (id === 'custom' ? current.host : ''),
      port: next.port,
      secure: next.secure,
      username: next.username ?? (current.username === 'resend' ? ownerEmail : current.username),
    }))
  }

  const run = (action: () => ReturnType<typeof sendTestEmail>) =>
    startTransition(
      guardAction(async () => {
        const result = await action()
        if (result.ok) toast.success(result.message ?? 'Saved')
        else toast.error(result.error)
        router.refresh()
      }),
    )

  const features: FeatureCard[] = [
    {
      id: 'service',
      title: 'Your email service',
      description: isResend
        ? 'Resend sends through its API: paste the API key and the address to send from.'
        : 'Pick your service, then paste its login. Gmail and Zoho need an app password, not your normal one.',
      icon: AtSign,
      accent: 'text-emerald-400',
      glow: CARD_GLOW.emerald,
      proof: {
        label: isResend ? 'Resend API' : 'SMTP',
        lines: isResend
          ? [
              { text: 'POST api.resend.com/emails', dim: true },
              { text: 'Authorization: Bearer re_…', dim: false },
              { text: provider.limit, dim: true },
            ]
          : [
              { text: `host: ${form.host || 'smtp.example.com'}`, dim: true },
              { text: `port: ${form.port} ${form.secure ? '(SSL)' : '(STARTTLS)'}`, dim: false },
              { text: provider.limit, dim: true },
            ],
      },
      extra: (
        <CardBody>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault()
              run(() => saveEmailConnection(form))
            }}
          >
            <div className="flex max-w-md flex-wrap gap-2" role="radiogroup" aria-label="Your email service">
              {SMTP_PROVIDERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={form.provider === item.id}
                  onClick={() => pickProvider(item.id)}
                  className={cn(
                    'rounded-full px-3 py-1 text-xs',
                    form.provider === item.id ? 'bg-zinc-100 font-medium text-zinc-900' : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800',
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <SetupLinks title={`Get your ${provider.label} details`} links={provider.links} className="max-w-md bg-[#0d0d0f] p-4 text-xs text-zinc-300" />

            {isResend ? null : (
              <>
                <div className="flex max-w-md flex-wrap items-end gap-3">
                  <div className="min-w-0 flex-1">
                    <LandingField label="SMTP server" htmlFor="smtp-host">
                      <input id="smtp-host" className={landingFieldClass} value={form.host} placeholder="smtp.example.com" onChange={(e) => setForm({ ...form, host: e.target.value })} />
                    </LandingField>
                  </div>
                  <div className="w-20">
                    <LandingField label="Port" htmlFor="smtp-port">
                      <input
                        id="smtp-port"
                        inputMode="numeric"
                        className={landingFieldClass}
                        value={form.port}
                        onChange={(e) => setForm({ ...form, port: Number(e.target.value.replace(/\D/g, '')) || 0 })}
                      />
                    </LandingField>
                  </div>
                  <label className="flex h-9 items-center gap-2 text-xs text-zinc-400">
                    <Switch checked={form.secure} onCheckedChange={(secure) => setForm({ ...form, secure, port: secure ? 465 : 587 })} />
                    SSL
                  </label>
                </div>
                <LandingField label="Username" htmlFor="smtp-user">
                  <input id="smtp-user" autoComplete="off" className={landingFieldClass} value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
                  <CardHint>{provider.usernameHint}</CardHint>
                </LandingField>
              </>
            )}
            <LandingField label={isResend ? 'Resend API key' : 'Password'} htmlFor="smtp-pass">
              <input
                id="smtp-pass"
                type="password"
                autoComplete="new-password"
                className={landingFieldClass}
                value={form.password}
                placeholder={connection ? 'Saved. Leave empty to keep it' : isResend ? 're_…' : ''}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
              <CardHint>{provider.passwordHint}</CardHint>
            </LandingField>
            <LandingField label="Send from (email)" htmlFor="smtp-from">
              <input id="smtp-from" type="email" className={landingFieldClass} value={form.fromEmail} onChange={(e) => setForm({ ...form, fromEmail: e.target.value })} />
              {isResend ? (
                <CardHint>
                  On a domain you verified in Resend. To try it first, use onboarding@resend.dev (it only delivers to your own Resend account email).
                </CardHint>
              ) : null}
            </LandingField>
            <LandingField label="Sender name (optional)" htmlFor="smtp-name">
              <input
                id="smtp-name"
                dir="auto"
                className={landingFieldClass}
                value={form.fromName}
                placeholder="Your business name"
                onChange={(e) => setForm({ ...form, fromName: e.target.value })}
              />
            </LandingField>
            <button type="submit" className={landingButton.primary} disabled={pending}>
              {pending ? 'Checking…' : connection ? 'Save and check' : 'Connect email'}
            </button>
            <CardHint>
              {isResend
                ? 'sts-ai checks the key with Resend before saving. Nothing is sent.'
                : 'sts-ai logs in to your email server to check these before saving. Nothing is sent.'}
            </CardHint>
          </form>
        </CardBody>
      ),
    },
    {
      id: 'sending',
      title: 'Sending from',
      description: connection
        ? `${connection.fromName ? `${connection.fromName} · ` : ''}${connection.fromEmail}`
        : platformFallback
          ? 'The platform’s shared address, until you connect your own.'
          : 'Nothing yet: forms and reminders can’t send email until you connect one.',
      icon: MailCheck,
      accent: 'text-amber-400',
      glow: CARD_GLOW.amber,
      proof: {
        label: 'Sends',
        lines: USES.slice(0, 4).map((use, index) => ({ text: use, dim: index > 0 })),
      },
      extra: (
        <CardBody>
          {connection?.lastError ? <CardWarning tone="rose">Last send failed: {connection.lastError}</CardWarning> : null}
          {connection ? (
            <>
              <LandingField label="Send the test to" htmlFor="test-to">
                <input id="test-to" type="email" className={landingFieldClass} value={testTo} onChange={(e) => setTestTo(e.target.value)} />
                {connection.host === 'smtp.resend.com' && connection.fromEmail.endsWith('@resend.dev') ? (
                  <CardHint>Resend&apos;s test sender only delivers to the email on your Resend account.</CardHint>
                ) : null}
              </LandingField>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={landingButton.light} disabled={pending} onClick={() => run(() => sendTestEmail({ to: testTo }))}>
                  Send test email
                </button>
                <button type="button" className={landingButton.danger} disabled={pending} onClick={() => run(disconnectEmail)}>
                  Disconnect
                </button>
              </div>
            </>
          ) : null}
          <ul className="max-w-md list-disc space-y-1 pl-5 text-xs text-zinc-500">
            {USES.map((use) => (
              <li key={use}>{use}</li>
            ))}
          </ul>
        </CardBody>
      ),
    },
    {
      id: 'replies',
      title: 'Replies by email',
      description:
        'People who sign up for a project with their email get a welcome from the project’s AI. When they reply, the AI answers about two minutes later. Take over any chat in Messages.',
      icon: Reply,
      accent: 'text-rose-400',
      glow: CARD_GLOW.rose,
      proof: {
        label: 'Webhook',
        lines: [
          { text: 'event: email.received', dim: true },
          { text: 'Resend → sts-ai', dim: false },
          { text: 'AI answers: ~2 min later', dim: true },
        ],
      },
      extra: <CardBody>{connection ? receiving : <CardHint>Connect your email first.</CardHint>}</CardBody>,
    },
  ]

  return <ChannelLanding kind="email" connected={Boolean(connection)} features={features} />
}
