'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Copy } from 'lucide-react'
import { toast } from '@/lib/toast'
import { saveEmailReceivingAction, turnOffEmailReceivingAction } from '@/actions/email'
import type { EmailReceivingView } from '@/lib/email/inboundEmail'
import { guardAction } from '@/lib/clientActionErrors'
import { CardHint } from './ChannelLanding'
import { LandingField, landingButton, landingFieldClass } from './IntegrationLanding'

/**
 * Replies by email: Resend receives mail for the creator's own domain and posts it here. A project
 * attendee's email is answered by the project's AI about two minutes later; it all shows in Messages.
 * Sits inside the Email page's "Replies by email" card, which carries the title.
 */
export function EmailReceiving({ view, webhookAddress }: { view: EmailReceivingView; webhookAddress: string | null }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [secret, setSecret] = useState('')
  const [replyAddress, setReplyAddress] = useState(view.replyAddress ?? '')

  const run = (action: () => ReturnType<typeof turnOffEmailReceivingAction>, after?: () => void) =>
    startTransition(
      guardAction(async () => {
        const result = await action()
        if (result.ok) {
          toast.success(result.message ?? 'Saved')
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

  if (!view.resend) {
    return (
      <CardHint>
        To have your project AI answer people&apos;s email replies, send with Resend (pick it under Your email service). Resend can
        receive mail for your own domain.
      </CardHint>
    )
  }

  const domain = view.fromEmail?.split('@')[1] ?? 'your domain'
  return (
    <div className="space-y-4">
      <p className="text-xs">
        <span className={view.on ? 'rounded-md bg-emerald-500/10 px-2 py-1 text-emerald-300' : 'rounded-md bg-zinc-900 px-2 py-1 text-zinc-400'}>
          {view.on ? 'Receiving' : 'Off'}
        </span>
      </p>

      <ol className="max-w-md list-decimal space-y-1 pl-5 text-xs text-zinc-400">
        <li>
          In Resend → Domains → {domain}, turn on <span className="font-medium text-zinc-100">Receiving</span> and add the MX record it
          shows at your DNS. If {domain} already gets mail elsewhere (Gmail, Zoho), add receiving on a subdomain such as reply.{domain}{' '}
          instead, so your inbox keeps working.
        </li>
        <li>
          Save once below to get your webhook address. In Resend → Webhooks, add it with the event{' '}
          <code className="font-mono text-zinc-200">email.received</code>.
        </li>
        <li>Paste that webhook&apos;s signing secret below and save again.</li>
        <li>Your Resend API key needs Full access (sending-only keys cannot read received mail).</li>
      </ol>

      {webhookAddress ? (
        <div className="flex max-w-md items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-md bg-[#0d0d0f] px-3 py-2 font-mono text-xs text-zinc-300">{webhookAddress}</code>
          <button type="button" className={landingButton.secondary} onClick={copy} aria-label="Copy webhook address">
            <Copy className="size-3.5" aria-hidden />
          </button>
        </div>
      ) : null}

      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault()
          run(() => saveEmailReceivingAction({ secret, replyAddress }), () => setSecret(''))
        }}
      >
        <LandingField label="Webhook signing secret" htmlFor="in-secret">
          <input
            id="in-secret"
            type="password"
            autoComplete="off"
            className={landingFieldClass}
            value={secret}
            onChange={(event) => setSecret(event.target.value)}
            placeholder={view.on ? 'Leave blank to keep the saved secret' : 'whsec_…'}
          />
        </LandingField>
        <LandingField label="Reply address (optional)" htmlFor="in-reply">
          <input
            id="in-reply"
            type="email"
            className={landingFieldClass}
            value={replyAddress}
            onChange={(event) => setReplyAddress(event.target.value)}
            placeholder={view.fromEmail ?? `hello@${domain}`}
          />
          <CardHint>Where replies go, on the domain that receives. Leave empty when that is your From address.</CardHint>
        </LandingField>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={landingButton.primary} disabled={pending}>
            {webhookAddress ? 'Save' : 'Get webhook address'}
          </button>
          {view.on ? (
            <button type="button" className={landingButton.danger} disabled={pending} onClick={() => run(() => turnOffEmailReceivingAction())}>
              Turn off
            </button>
          ) : null}
        </div>
      </form>
      {view.on ? (
        <CardHint>{view.lastInboundAt ? `Last email received ${new Date(view.lastInboundAt).toLocaleString()}.` : 'No email received yet.'}</CardHint>
      ) : null}
    </div>
  )
}
