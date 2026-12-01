'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type ReactNode } from 'react'
import { BadgeDollarSign, ClipboardList, FileSpreadsheet, Loader2, MapPin, Sparkles, Video } from 'lucide-react'
import { findLeadMatchesAction } from '@/actions/agentRequests'
import { Button } from '@/components/ui/button'
import { RevopsPipelineHero, type PipelineNode, type QueryPreset } from '@/components/ui/revops-pipeline-hero'
import { guardAction } from '@/lib/clientActionErrors'
import type { AutomationData, AutomationDestinationId, AutomationPresetId, AutomationSourceId } from '@/lib/leads/automation/automationData'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'

const SOURCE_ICON: Record<AutomationSourceId, ReactNode> = {
  maps: <MapPin className="h-5 w-5 text-rose-400" aria-hidden />,
  meetings: <Video className="h-5 w-5 text-sky-400" aria-hidden />,
  imports: <FileSpreadsheet className="h-5 w-5 text-emerald-400" aria-hidden />,
  forms: <ClipboardList className="h-5 w-5 text-amber-400" aria-hidden />,
  buyers: <BadgeDollarSign className="h-5 w-5 text-violet-400" aria-hidden />,
}

/** Plain tiles for the apps (names, not their logos). */
function AppTile({ text, className }: { text: string; className: string }) {
  return <span className={cn('flex h-6 min-w-6 items-center justify-center rounded-md px-1 text-[9px] font-bold tracking-tight', className)}>{text}</span>
}

const DESTINATION_ICON: Record<AutomationDestinationId, ReactNode> = {
  twenty: <AppTile text="20" className="bg-white text-black" />,
  listmonk: <AppTile text="lm" className="bg-sky-600 text-white" />,
  mautic: <AppTile text="M" className="bg-indigo-900 text-white" />,
  n8n: <AppTile text="n8n" className="bg-rose-500 text-white" />,
}

const plural = (count: number, word: string) => `${count.toLocaleString('en-US')} ${word}${count === 1 ? '' : 's'}`

/**
 * Lead → Automation: the creator's leads flow from where they came from, through a segment worth
 * acting on, to the apps they run on their own server. Approvals themselves are in Notifications.
 */
export function AutomationView({ data }: { data: AutomationData }) {
  const router = useRouter()
  const [presetId, setPresetId] = useState<AutomationPresetId>(data.presets[0]?.id ?? 'high-fit')
  const [finding, startFinding] = useTransition()

  const sources: PipelineNode[] = data.sources.map((source) => ({
    id: source.id,
    name: source.name,
    role: 'source',
    category: source.category,
    status: source.id === 'buyers' ? plural(source.count, 'buyer') : source.id === 'forms' ? plural(source.count, 'request') : plural(source.count, 'lead'),
    icon: SOURCE_ICON[source.id],
    muted: source.count === 0,
  }))
  const destinations: PipelineNode[] = data.destinations.map((destination) => ({
    id: destination.id,
    name: destination.name,
    role: 'destination',
    category: destination.category,
    status: destination.connected ? 'Connected' : 'Not connected',
    icon: DESTINATION_ICON[destination.id],
    muted: !destination.connected,
  }))
  const presets: QueryPreset[] = data.presets.map((preset) => ({
    id: preset.id,
    label: preset.label,
    segments: preset.segments,
    people: preset.people,
    total: preset.total,
    activeSourceIds: preset.sourceIds,
    activeDestinationIds: preset.destinationIds,
  }))

  const findMatches = () =>
    startFinding(
      guardAction(async () => {
        const result = await findLeadMatchesAction()
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        const { looked, matched } = result.data
        if (looked === 0) toast.info('No new leads to check', { description: 'Every open lead with an email was checked recently.' })
        else if (matched === 0) toast.info(`Checked ${plural(looked, 'lead')}`, { description: 'None clearly needs what you sell yet.' })
        else toast.success(`${plural(matched, 'match')} found`, { description: 'Each one is in your notifications (the STS button) with its email to edit and approve.' })
        router.refresh()
      }),
    )

  const action = (() => {
    switch (presetId) {
      case 'high-fit':
        return (
          <>
            <Button onClick={findMatches} disabled={finding}>
              {finding ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
              {finding ? 'Checking your leads…' : 'Find new matches'}
            </Button>
            <Button asChild variant="outline">
              <Link href="/lead/list">Open lead list</Link>
            </Button>
          </>
        )
      case 'follow-ups':
        return (
          <>
            <Button asChild>
              <Link href="/lead/calendar">Open your calendar</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/lead/list">Open lead list</Link>
            </Button>
          </>
        )
      case 'new-leads':
        return (
          <>
            <Button onClick={findMatches} disabled={finding}>
              {finding ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
              {finding ? 'Checking your leads…' : 'Match them to your offers'}
            </Button>
            <Button asChild variant="outline">
              <Link href="/lead/list">Open lead list</Link>
            </Button>
          </>
        )
      case 'unpaid':
        return (
          <Button asChild>
            <Link href="/projects">Open your projects</Link>
          </Button>
        )
    }
  })()

  return (
    <div className="h-full overflow-y-auto overscroll-contain pb-10 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <RevopsPipelineHero
        headline="Lead automation"
        subtitle="Your leads flow in from everywhere you find them. Pick a segment, let the AI write to the best ones, and sync them to the apps on your own server."
        action={action}
        connectLabel="Collect"
        syncLabel="Sync"
        presets={presets}
        defaultPresetId={presetId}
        sources={sources}
        destinations={destinations}
        emptyPeople="Nobody in this segment yet. It fills as leads, matches and orders come in."
        onPresetChange={(preset) => setPresetId(preset.id as AutomationPresetId)}
        onNodeSelect={(node) => {
          if (node?.role !== 'destination') return
          const destination = data.destinations.find((d) => d.id === node.id)
          if (!destination) return
          // Not connected: open its page in Integrations. Connected: say what it does today.
          if (!destination.connected) router.push(destination.href)
          else if (destination.available) toast.info(`${destination.name} is connected`, { description: destination.syncs })
          else
            toast.info(`${destination.name} is connected`, {
              description: `Its contacts import from Lead → Apps. Sending a segment to ${destination.name} comes next.`,
              action: { label: 'Open Lead → Apps', onClick: () => router.push('/lead/apps') },
              duration: 9000,
            })
        }}
      />
    </div>
  )
}
