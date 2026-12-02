'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Copy } from 'lucide-react'
import { toast } from '@/lib/toast'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { saveEmailReceivingAction, turnOffEmailReceivingAction } from '@/actions/email'
import type { EmailReceivingView } from '@/lib/email/inboundEmail'
import { guardAction } from '@/lib/clientActionErrors'

/**
 * Replies by email: Resend receives mail for the creator's own domain and posts it here. A project
 * attendee's email is answered by the project's AI about two minutes later; it all shows in Messages.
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
      <section className="space-y-1 rounded-xl border bg-card p-5 text-sm">
        <h2 className="font-medium">Replies by email</h2>
        <p className="text-muted-foreground">
          To have your project AI answer people&apos;s email replies, send with Resend (pick it above). Resend can receive mail for your
          own domain.
        </p>
      </section>
    )
  }

  const domain = view.fromEmail?.split('@')[1] ?? 'your domain'
  return (
    <section className="space-y-4 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-medium">Replies by email</h2>
          <p className="text-sm text-muted-foreground">
            People who sign up for a project with their email get a welcome from the project&apos;s AI. When they reply, the AI
            answers about two minutes later. Take over any chat in Messages.
          </p>
        </div>
        <Badge variant={view.on ? 'secondary' : 'outline'}>{view.on ? 'Receiving' : 'Off'}</Badge>
      </div>

      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>
          In Resend → Domains → {domain}, turn on <span className="font-medium text-foreground">Receiving</span> and add the MX record it
          shows at your DNS. If {domain} already gets mail elsewhere (Gmail, Zoho), add receiving on a subdomain such as reply.{domain}{' '}
          instead, so your inbox keeps working.
        </li>
        <li>
          Save once below to get your webhook address. In Resend → Webhooks, add it with the event{' '}
          <code className="font-mono text-xs">email.received</code>.
        </li>
        <li>Paste that webhook&apos;s signing secret below and save again.</li>
        <li>Your Resend API key needs Full access (sending-only keys cannot read received mail).</li>
      </ol>

      {webhookAddress ? (
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-3 py-2 font-mono text-xs">{webhookAddress}</code>
          <Button size="sm" variant="outline" type="button" onClick={copy} aria-label="Copy webhook address">
            <Copy className="size-4" aria-hidden />
          </Button>
        </div>
      ) : null}

      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          run(() => saveEmailReceivingAction({ secret, replyAddress }), () => setSecret(''))
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="in-secret">Webhook signing secret</Label>
          <Input
            id="in-secret"
            type="password"
            autoComplete="off"
            value={secret}
            onChange={(event) => setSecret(event.target.value)}
            placeholder={view.on ? 'Leave blank to keep the saved secret' : 'whsec_…'}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="in-reply">Reply address (optional)</Label>
          <Input
            id="in-reply"
            type="email"
            value={replyAddress}
            onChange={(event) => setReplyAddress(event.target.value)}
            placeholder={view.fromEmail ?? `hello@${domain}`}
          />
          <p className="text-xs text-muted-foreground">
            Where replies go, on the domain that receives. Leave empty when that is your From address.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" type="submit" disabled={pending}>
            {webhookAddress ? 'Save' : 'Get webhook address'}
          </Button>
          {view.on ? (
            <Button size="sm" type="button" variant="ghost" disabled={pending} onClick={() => run(() => turnOffEmailReceivingAction())}>
              Turn off
            </Button>
          ) : null}
        </div>
      </form>
      {view.on ? (
        <p className="text-xs text-muted-foreground">
          {view.lastInboundAt ? `Last email received ${new Date(view.lastInboundAt).toLocaleString()}.` : 'No email received yet.'}
        </p>
      ) : null}
    </section>
  )
}
