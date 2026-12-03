import { redirect } from 'next/navigation'
import { onAuthenticateUser } from '@/actions/auth'
import { SETUP_LINKS } from '@/lib/integrations/setupLinks'
import { publicBaseUrl } from '@/lib/offers/publicBaseUrl'
import { loadWhatsAppConnectionView, webhookUrl } from '@/lib/whatsapp/connection'
import { WhatsAppSettings } from '../_components/WhatsAppSettings'
import { WhatsAppProjectTemplates } from '../_components/WhatsAppProjectTemplates'

/** The creator's own WhatsApp number, through their Kapso project. */
export default async function WhatsAppIntegrationPage() {
  const auth = await onAuthenticateUser()
  if (!auth.user) redirect('/sign-in')
  const view = await loadWhatsAppConnectionView(auth.user.id)
  const baseUrl = publicBaseUrl() || process.env.NEXT_PUBLIC_APP_URL || ''

  return (
    <WhatsAppSettings
      view={view}
      webhookAddress={view.webhookToken ? webhookUrl(baseUrl, view.webhookToken) : null}
      setup={SETUP_LINKS.whatsapp}
      templates={view.connected ? <WhatsAppProjectTemplates greeting={view.greetingTemplate} reminder={view.reminderTemplate} /> : null}
    />
  )
}
