import { redirect } from 'next/navigation'
import { onAuthenticateUser } from '@/actions/auth'
import { prismaClient } from '@/lib/prismaClient'
import { publicBaseUrl } from '@/lib/offers/publicBaseUrl'
import { inboundEmailUrl, loadEmailReceivingView } from '@/lib/email/inboundEmail'
import { EmailSettings } from '../_components/EmailSettings'
import { EmailReceiving } from '../_components/EmailReceiving'

/** The creator's own outgoing email, shared by Form, callback requests, Reviews and webinar reminders. */
export default async function EmailIntegrationPage() {
  const auth = await onAuthenticateUser()
  if (!auth.user) redirect('/sign-in')
  const row = await prismaClient.emailConnection.findUnique({
    where: { userId: auth.user.id },
    select: { provider: true, host: true, port: true, secure: true, username: true, fromEmail: true, fromName: true, verifiedAt: true, lastError: true },
  })
  const receiving = await loadEmailReceivingView(auth.user.id)
  const baseUrl = publicBaseUrl() || process.env.NEXT_PUBLIC_APP_URL || ''
  const platformFallback = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)

  return (
    <EmailSettings
      ownerEmail={auth.user.email ?? ''}
      platformFallback={platformFallback}
      connection={row ? { ...row, verifiedAt: row.verifiedAt?.toISOString() ?? null } : null}
      receiving={row ? <EmailReceiving view={receiving} webhookAddress={receiving.token ? inboundEmailUrl(baseUrl, receiving.token) : null} /> : null}
    />
  )
}
