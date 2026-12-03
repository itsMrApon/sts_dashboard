'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition, type ReactNode } from 'react'
import { Copy, KeyRound, PlugZap, Users, Webhook } from 'lucide-react'
import { toast } from '@/lib/toast'
import { Switch } from '@/components/ui/switch'
import type { FeatureCard } from '@/components/ui/dev-tool-landing-page'
import { disconnectWhatsApp, saveWhatsApp, testWhatsApp } from '@/actions/whatsapp'
import type { IntegrationSetupLink } from '@/lib/integrations/setupLinks'
import type { WhatsAppConnectionView } from '@/lib/whatsapp/connection'
import { guardAction } from '@/lib/clientActionErrors'
import { CARD_GLOW, CardBody, CardHint, ChannelLanding } from './ChannelLanding'
import { LandingField, landingButton, landingFieldClass } from './IntegrationLanding'

/** Integrations → WhatsApp: your Kapso project, its webhook, and the templates project sign-ups get. */
export function WhatsAppSettings({
  view,
  webhookAddress,
  templates,
  setup,
}: {
  view: WhatsAppConnectionView
  webhookAddress: string | null
  /** The project sign-up templates, once connected. */
  templates: ReactNode
  setup: { links: IntegrationSetupLink[]; note?: string }
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [apiKey, setApiKey] = useState('')
  const [phoneNumberId, setPhoneNumberId] = useState(view.phoneNumberId ?? '')
  const [webhookSecret, setWebhookSecret] = useState('')
  const [aiReplies, setAiReplies] = useState(view.aiReplies)

  const run = (action: () => ReturnType<typeof testWhatsApp>, fallback: string, after?: () => void) =>
    startTransition(
      guardAction(async () => {
        const result = await action()
        if (result.ok) {
          toast.success(result.message ?? fallback)
          after?.()
          router.refresh()
        } else toast.error(result.error)
      }),
    )

  const copy = async () => {
    if (!webhookAddress) return
    try {
      await navigator.clipboard.writeText(webhookAddress)
      toast.success('Webhook address copied')
    } catch {
      toast.error('Copy did not work. Select the address and copy it.')
    }
  }

  const features: FeatureCard[] = [
    {
      id: 'kapso',
      title: 'Your Kapso project',
      description: 'From kapso.ai: a project API key, and the number’s Phone number ID. The webhook secret is any long text you also put on the Kapso webhook.',
      icon: KeyRound,
      accent: 'text-emerald-400',
      glow: CARD_GLOW.emerald,
      proof: {
        label: 'Auth contract',
        lines: [
          { text: 'header: X-API-Key', dim: true },
          { text: 'Kapso API key + Phone number ID', dim: false },
          { text: view.connected ? `number: ${view.displayPhone ?? 'connected'}` : 'mode: none until pasted', dim: true },
        ],
      },
      extra: (
        <CardBody>
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault()
              run(() => saveWhatsApp({ apiKey, phoneNumberId, webhookSecret, aiReplies }), 'WhatsApp saved', () => {
                setApiKey('')
                setWebhookSecret('')
              })
            }}
          >
            <LandingField label="Kapso API key" htmlFor="wa-key">
              <input
                id="wa-key"
                type="password"
                autoComplete="off"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder={view.connected ? 'Leave blank to keep the saved key' : 'Your project API key'}
                className={landingFieldClass}
              />
            </LandingField>
            <LandingField label="Phone number ID" htmlFor="wa-phone">
              <input
                id="wa-phone"
                inputMode="numeric"
                autoComplete="off"
                value={phoneNumberId}
                onChange={(event) => setPhoneNumberId(event.target.value)}
                placeholder="123456789012345"
                className={landingFieldClass}
              />
            </LandingField>
            <LandingField label="Webhook secret key" htmlFor="wa-secret">
              <input
                id="wa-secret"
                type="password"
                autoComplete="off"
                value={webhookSecret}
                onChange={(event) => setWebhookSecret(event.target.value)}
                placeholder={view.connected ? 'Leave blank to keep the saved secret' : 'The secret key on your Kapso webhook'}
                className={landingFieldClass}
              />
            </LandingField>
            <label className="flex max-w-md items-center justify-between gap-3 rounded-lg bg-[#0d0d0f] p-3">
              <span>
                <span className="font-medium text-zinc-100">Chat AI answers on WhatsApp</span>
                <span className="block text-xs text-zinc-500">Turn off to only collect the messages. Take over in a pipeline still pauses one chat.</span>
              </span>
              <Switch checked={aiReplies} onCheckedChange={setAiReplies} aria-label="Chat AI answers on WhatsApp" />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={landingButton.primary} disabled={pending}>
                {view.connected ? 'Save' : 'Connect'}
              </button>
              {view.connected ? (
                <>
                  <button type="button" className={landingButton.secondary} disabled={pending} onClick={() => run(() => testWhatsApp(), 'Connected')}>
                    <span className="inline-flex items-center gap-1.5">
                      <PlugZap className="size-3.5" aria-hidden />
                      Test connection
                    </span>
                  </button>
                  <button type="button" className={landingButton.danger} disabled={pending} onClick={() => run(() => disconnectWhatsApp(), 'Disconnected')}>
                    Disconnect
                  </button>
                </>
              ) : null}
            </div>
          </form>
        </CardBody>
      ),
    },
    {
      id: 'webhook',
      title: 'Webhook address',
      description: 'In Kapso, add a webhook for this number with this address, the event whatsapp.message.received, and the same secret key you saved.',
      icon: Webhook,
      accent: 'text-amber-400',
      glow: CARD_GLOW.amber,
      proof: {
        label: 'Webhook',
        lines: [
          { text: 'event: whatsapp.message.received', dim: true },
          { text: webhookAddress ? `POST ${webhookAddress}` : 'POST (after you connect)', dim: false },
          { text: view.lastInboundAt ? `last: ${new Date(view.lastInboundAt).toLocaleDateString()}` : 'last: none yet', dim: true },
        ],
      },
      extra: (
        <CardBody>
          {webhookAddress ? (
            <>
              <div className="flex max-w-md items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-md bg-[#0d0d0f] px-3 py-2 font-mono text-xs text-zinc-300">{webhookAddress}</code>
                <button type="button" className={landingButton.secondary} onClick={copy} aria-label="Copy webhook address">
                  <Copy className="size-3.5" aria-hidden />
                </button>
              </div>
              <CardHint>
                {view.lastInboundAt ? `Last message received ${new Date(view.lastInboundAt).toLocaleString()}.` : 'No messages received yet.'}
              </CardHint>
            </>
          ) : (
            <CardHint>Connect your Kapso project first. Your address shows here.</CardHint>
          )}
        </CardBody>
      ),
    },
    {
      id: 'signups',
      title: 'Project sign-ups',
      description:
        'When someone signs up for a project with WhatsApp, they get your greeting at once. When they answer, the project’s AI chats with them, and you see it in Messages.',
      icon: Users,
      accent: 'text-rose-400',
      glow: CARD_GLOW.rose,
      proof: {
        label: 'Templates',
        lines: [
          { text: `greeting: ${view.greetingTemplate?.split('|')[0] ?? 'none'}`, dim: false },
          { text: `reminder: ${view.reminderTemplate?.split('|')[0] ?? 'none'}`, dim: true },
          { text: 'after 24 h: approved templates only', dim: true },
        ],
      },
      extra: <CardBody>{view.connected ? templates : <CardHint>Connect your Kapso project first.</CardHint>}</CardBody>,
    },
  ]

  return <ChannelLanding kind="whatsapp" connected={view.connected} features={features} setup={setup} />
}
