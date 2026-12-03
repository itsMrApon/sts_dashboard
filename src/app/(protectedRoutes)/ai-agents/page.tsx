import { redirect } from 'next/navigation'
import { describeEngine } from '@/lib/agents/engineOptions'
import { getEngineForUser } from '@/lib/agents/engineSettings'
import { loadServicesContext } from '../services/_lib/servicesContext'
import { loadBrainSummary } from './brain/_lib/loadBrainSummary'
import { AgentsFolders } from './_components/AgentsFolders'

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

/** The old single page took ?assistant, ?new and ?list: those links now open Assistants. */
const ASSISTANT_PARAMS = ['assistant', 'new', 'list'] as const

/** AI Agents home: three folders, Config (the engine), Assistants (who talks) and Brain (what they know). */
export default async function AiAgentsPage({ searchParams }: Props) {
  const params = await searchParams
  if (ASSISTANT_PARAMS.some((key) => key in params)) {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      for (const item of Array.isArray(value) ? value : [value ?? '']) query.append(key, item)
    }
    redirect(`/ai-agents/assistants?${query.toString()}`)
  }

  const { user } = await loadServicesContext()
  const [engineView, brain] = await Promise.all([getEngineForUser(user.id), loadBrainSummary()])
  const engine = describeEngine(engineView.engine, engineView.voiceLabel)

  // A department counts once it knows something: its website content or a kept note.
  const notes = brain.memory.byArea
  const filledParts = [
    brain.menu.items > 0 || brain.live.shown > 0 || notes.sales.kept > 0,
    brain.docs.count > 0 || brain.contact.ready || notes.support.kept > 0,
    brain.links.platforms.length > 0 || brain.reviews.approved > 0 || notes.marketing.kept > 0,
    brain.finance.keyDates > 0 || notes.finance.kept > 0,
    Boolean(brain.ops.hours) || notes.ops.kept > 0,
  ].filter(Boolean).length
  const assistantCount = brain.assistants.length

  return (
    <AgentsFolders
      status={{
        config: {
          on: engineView.source === 'settings',
          label: `${engine.llm}${engineView.source === 'settings' ? '' : ' (default)'}`,
        },
        assistants: {
          on: assistantCount > 0,
          label: assistantCount > 0 ? `${assistantCount} assistant${assistantCount === 1 ? '' : 's'}` : 'None yet',
        },
        brain: { on: filledParts > 0, label: `${filledParts} of 5 departments filled` },
      }}
    />
  )
}
