import { prismaClient } from '@/lib/prismaClient'
import { getBusinessServices, type ServiceAssistant } from '@/lib/services/serviceConfig'
import { loadServicesContext } from './_lib/servicesContext'
import { ServicesFolders, type HubStatus } from './_components/ServicesFolders'

/** A service card's status: live, off, or still waiting for its assistant (AI Agents). */
function serviceStatus(on: boolean, agent: ServiceAssistant | null): HubStatus {
  if (!agent) return { on: false, label: 'Needs assistant' }
  return { on, label: `${on ? 'On' : 'Off'} · ${agent.name}` }
}

/**
 * Services home: the AI website services (Chat, Voice, Form, Tour) and their website connection, as a folder tray. What the AI
 * knows about the business (Menu, Docs, Links, Live, Contact, Reviews) is under AI Agents → Brain.
 */
export default async function ServicesPage() {
  const { business, connection } = await loadServicesContext()
  const [services, wizard] = await Promise.all([
    getBusinessServices(business.workspaceId),
    prismaClient.voiceWizard.findFirst({ where: { userId: business.userId, webinarId: null }, select: { isPublished: true } }),
  ])
  const tourLive = Boolean(wizard?.isPublished && services.tour.agent)

  return (
    <div className="flex w-full flex-col gap-3">
      <ServicesFolders
        status={{
          chat: serviceStatus(services.chat.enabled, services.chat.agent),
          speak: serviceStatus(services.speak.enabled, services.speak.agent),
          form: serviceStatus(services.form.enabled, services.form.agent),
          wizard: services.tour.agent
            ? { on: tourLive, label: `${tourLive ? 'Live' : wizard ? 'Draft' : 'Off'} · ${services.tour.agent.name}` }
            : { on: false, label: 'Needs assistant' },
          connection: connection.connected
            ? { on: !connection.localOnly, label: connection.localOnly ? 'Add your live website' : 'Website connected' }
            : { on: false, label: 'Connect your website' },
        }}
      />
    </div>
  )
}
