import { cookies } from 'next/headers'
import { getAssistantServiceSettings, listAssistants } from '@/actions/assistants'
import { getAgentEngineSettings } from '@/actions/agentEngine'
import { PageViewport } from '@/components/ReusableComponent/PageViewport'
import { ASSISTANT_SERVICE_META, LOOK_KEYS, isSlotService, type SlotService } from '@/lib/agents/assistantServices'
import { describeEngine, engineSpeaksBangla } from '@/lib/agents/engineOptions'
import { getBusinessServices } from '@/lib/services/serviceConfig'
import { canSendEmail } from '@/lib/email/sendEmail'
import { sanitizeChatConfig, sanitizeFormConfig, sanitizeSpeakConfig } from '@/lib/services/types'
import { getWizardForOwner, listWebsitePages, listWebsiteTours } from '@/lib/wizard/wizardRepo'
import { pageMatches } from '@/lib/wizard/tourPages'
import { getWebsiteConnection } from '@/lib/embed/websiteConnection'
import { getFirstAgentBuild } from '@/lib/onboarding/firstAgent'
import { loadServicesContext } from '../../services/_lib/servicesContext'
import { RAIL_COOKIE } from '../_components/railCookie'
import { AssistantWorkspace, type AssistantBehaviour } from '../_components/AssistantWorkspace'
import type { TourView } from '../_components/TourPages'
import { FirstAgentsBuilding } from '../_components/FirstAgentsBuilding'

type Props = { searchParams: Promise<{ assistant?: string; new?: string; list?: string; page?: string }> }

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

/** Drops a service's look keys: behaviour drafts never carry colours or the orb. */
function behaviourOnly(service: 'chat' | 'voice' | 'form', config: Record<string, unknown>) {
  const look: readonly string[] = LOOK_KEYS[service]
  return Object.fromEntries(Object.entries(config).filter(([key]) => !look.includes(key)))
}

/**
 * AI Agents: your assistants, one per service (Chat, Voice, Form, Tour). Each holds its prompt and
 * its service's behaviour; /services keeps only the looks, switch and website code.
 */
export default async function AiAgentsPage({ searchParams }: Props) {
  const [{ business, user }, params, cookieStore] = await Promise.all([loadServicesContext(), searchParams, cookies()])
  // The assistants rail starts collapsed (more room for the editor) until someone opens it.
  const railCollapsed = cookieStore.get(RAIL_COOKIE)?.value !== 'open'
  const [assistants, engineResult, services] = await Promise.all([
    listAssistants(),
    getAgentEngineSettings(),
    getBusinessServices(business.workspaceId),
  ])
  const engineView = engineResult.ok
    ? { engine: engineResult.engine, source: engineResult.source, voiceLabel: engineResult.voiceLabel }
    : null
  const engineSummary = engineView ? describeEngine(engineView.engine, engineView.voiceLabel) : null

  const newService: SlotService | 'pick' | null = isSlotService(params.new)
    ? params.new
    : params.new !== undefined || (assistants.length === 0 && params.list === undefined)
      ? 'pick'
      : null
  // ?list (phones: the list toggle) puts the list in front but keeps the assistant open behind it,
  // so the same toggle flips straight back. The new-assistant steps open over whichever is open.
  const showList = params.list !== undefined
  const selected = assistants.find((assistant) => assistant.id === params.assistant) ?? assistants[0] ?? null

  // The selected assistant's behaviour for each service it can run. It starts from what the live
  // service uses (so a new assistant isn't blank) and its own saved settings win.
  let behaviour: AssistantBehaviour | null = null
  if (selected) {
    const stored = await getAssistantServiceSettings(selected.id)
    const own = stored.ok ? stored.settings : {}
    behaviour = {
      chat: sanitizeChatConfig({ ...services.chat.config, ...behaviourOnly('chat', record(own.chat)) }),
      voice: sanitizeSpeakConfig({ ...services.speak.config, ...behaviourOnly('voice', record(own.voice)) }),
      form: sanitizeFormConfig({ ...services.form.config, ...behaviourOnly('form', record(own.form)) }),
    }
  }
  // The website tour belongs to the Tour assistant: its pages, and the open page's sections.
  const websiteUrl = (await getWebsiteConnection(business.roomName)).origin ?? null
  let tour: TourView | null = null
  if (selected && selected.id === services.tour.agent?.id) {
    const [pages, seenPages] = await Promise.all([listWebsiteTours(business.userId), listWebsitePages(business.workspaceId)])
    const open = pages.find((page) => page.slug === params.page) ?? pages[0] ?? null
    const current = open ? await getWizardForOwner(open.slug, business.userId) : null
    const sections = open ? [...new Set(seenPages.filter((seen) => pageMatches(open.pagePath, seen.path)).flatMap((seen) => seen.sections))] : []
    tour = { pages, current, sections, websiteUrl }
  }
  // Setup's assistants build in the background; say so while they do, or the list looks short.
  const firstBuild = getFirstAgentBuild(user.id)
  const building = firstBuild?.status === 'building' ? firstBuild.services.map((id) => ASSISTANT_SERVICE_META[id].noun) : null

  return (
    // Edge to edge: the workspace (list + canvas) starts right under the header and fills the rest
    // of the screen. Phones undo the page's px-4. md+ is fixed from the sidebar (w-28) to the right
    // edge, so the centred container (which clips sideways overflow) can't leave a gap; top stays
    // auto, so it sits where the page puts it, right under the header.
    <PageViewport
      bottomPad={0}
      className="-mx-4 -mt-6 flex min-h-0 flex-col overflow-hidden md:fixed md:left-28 md:right-0 md:mx-0 md:-mt-10"
    >
      {building ? <FirstAgentsBuilding labels={building} /> : null}
      <AssistantWorkspace
        key={selected?.id ?? 'none'}
        roomName={business.roomName}
        businessName={business.name}
        assistants={assistants}
        selected={selected}
        behaviour={behaviour}
        tour={tour}
        tourAssistantId={services.tour.agent?.id ?? null}
        websiteUrl={websiteUrl}
        openTour={Boolean(params.page)}
        newService={newService}
        engine={
          engineSummary
            ? { llm: engineSummary.llm, llmProvider: engineSummary.llmProvider, voice: engineSummary.voice, voiceProvider: engineSummary.voiceProvider, stt: engineSummary.stt }
            : null
        }
        railCollapsed={railCollapsed}
        autoSelected={Boolean(selected) && (showList || selected?.id !== params.assistant)}
        voiceLabel={engineSummary ? `${engineSummary.voice} · ${engineSummary.voiceProvider}` : 'Default voice'}
        voiceSpeaksBangla={engineView ? engineSpeaksBangla(engineView.engine) : false}
        ownerEmail={user.email ?? ''}
        emailReady={await canSendEmail(user.id)}
      />
    </PageViewport>
  )
}
