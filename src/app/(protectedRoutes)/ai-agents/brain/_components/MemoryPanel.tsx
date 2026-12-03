'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Bot, BrainCircuit, Globe2, Loader2, MessageSquare, Mic, PenLine, PhoneCall, Sparkles, UserSearch, Video, type LucideIcon } from 'lucide-react'
import { addMemory, forgetMemory, keepMemory, learnFromMyWebsite, learnMemoriesNow } from '@/actions/brainMemory'
import { MetadataList, MetadataListItem } from '@/components/ui/astryx-metadata-list'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { WorkflowChip } from '@/components/ui/project-workflow-tree'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { guardAction } from '@/lib/clientActionErrors'
import { MEMORY_AREAS, MEMORY_AREA_LABEL, MEMORY_TEXT_MAX, MEMORY_TITLE_MAX, type MemoryArea, type MemoryView as Memory } from '@/lib/brain/memory/memoryTypes'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import type { MemoryData, MemoryReaderNodeId, MemorySourceNodeId } from '../_lib/loadMemoryData'
import { IconTile, LIST_THEME, PanelBadge, PanelBody, PanelHeader, PanelShell, PanelTabs, SectionLabel, useNarrow } from './panelKit'

/** The same colours the Brain map uses for its parts and feeds. */
export const AREA_COLOR: Record<MemoryArea, string> = {
  sales: '#6366F1',
  support: '#0EA5E9',
  marketing: '#F43F5E',
  finance: '#10B981',
  ops: '#F59E0B',
}

const SOURCE_ICON: Record<MemorySourceNodeId, { icon: LucideIcon; color: string }> = {
  website: { icon: Globe2, color: '#0EA5E9' },
  conversation: { icon: MessageSquare, color: '#8B5CF6' },
  call: { icon: PhoneCall, color: '#10B981' },
  meeting: { icon: Video, color: '#F59E0B' },
  leads: { icon: UserSearch, color: '#F43F5E' },
}

const READER_ICON: Record<MemoryReaderNodeId, { icon: LucideIcon; color: string }> = {
  chat: { icon: MessageSquare, color: '#6366F1' },
  voice: { icon: Mic, color: '#0EA5E9' },
  messages: { icon: PenLine, color: '#8B5CF6' },
  agents: { icon: Bot, color: '#10B981' },
}

type Tab = 'review' | 'kept' | 'people'
type ActionResult = { ok: true; message?: string } | { ok: false; error: string }

/**
 * Brain → Memory as a popup over the Brain map: where the business learns from, what reads it,
 * the mix of what it knows, and the memories to keep, edit or forget. "Tell the Brain" stays at
 * the bottom so a new memory is always one line away.
 */
export function MemoryPanel({ data, open, onOpenChange }: { data: MemoryData; open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter()
  const [tab, setTab] = useState<Tab>(data.suggested.length > 0 ? 'review' : 'kept')
  const [areaFilter, setAreaFilter] = useState<MemoryArea | null>(null)
  const [learning, startLearning] = useTransition()
  const [reading, startReading] = useTransition()
  const narrow = useNarrow()

  const business = data.approved.filter((memory) => !memory.personEmail)
  const people = data.approved.filter((memory) => memory.personEmail)
  const lists: Record<Tab, Memory[]> = { review: data.suggested, kept: business, people }
  const shown = lists[tab].filter((memory) => !areaFilter || memory.area === areaFilter)

  // The mix of what the business knows, by area (kept memories only).
  const mix = MEMORY_AREAS.map((area) => ({ area, count: data.approved.filter((memory) => memory.area === area).length })).filter((row) => row.count > 0)

  const runWithToast = (start: typeof startLearning, action: () => Promise<ActionResult>) =>
    start(
      guardAction(async () => {
        const result = await action()
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        toast.success(result.message ?? 'Done')
        router.refresh()
      }),
    )

  const status =
    data.suggested.length > 0 ? <PanelBadge tone="amber">{data.suggested.length} to review</PanelBadge> : <PanelBadge tone="emerald">{data.approved.length} kept</PanelBadge>

  return (
    <PanelShell open={open} onOpenChange={onOpenChange}>
      <PanelHeader
        icon={BrainCircuit}
        color="#8B5CF6"
        title="Memory"
        badge={status}
        description="Every department's inbox: what your business learned by itself. Nothing reaches your assistants until you keep it."
      />
      <PanelBody>
            <section className="flex flex-col gap-3" aria-label="Where it learns">
              <SectionLabel
                right={
                  <div className="flex gap-1.5">
                    <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => runWithToast(startLearning, learnMemoriesNow)} disabled={learning}>
                      {learning ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Sparkles className="h-3.5 w-3.5" aria-hidden />}
                      {learning ? 'Reading…' : 'Learn now'}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 px-2.5 text-xs"
                      onClick={() => (data.website.live ? runWithToast(startReading, learnFromMyWebsite) : router.push('/services/connection'))}
                      disabled={reading}
                    >
                      {reading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Globe2 className="h-3.5 w-3.5" aria-hidden />}
                      {reading ? 'Reading…' : data.website.live ? 'Read website' : 'Connect website'}
                    </Button>
                  </div>
                }
              >
                Where it learns
              </SectionLabel>
              <div style={LIST_THEME}>
                <MetadataList label={{ position: 'start', width: narrow ? 104 : 132 }}>
                  {data.sources.map((source) => (
                    <MetadataListItem key={source.id} label={source.name} icon={<IconTile {...SOURCE_ICON[source.id]} />}>
                      <span className={cn(source.muted && 'text-muted-foreground')}>{source.status}</span>
                      <span className="text-muted-foreground max-sm:hidden"> · {source.category}</span>
                    </MetadataListItem>
                  ))}
                  <MetadataListItem label="Read by" icon={<IconTile icon={Sparkles} color="#64748B" />}>
                    <span className="flex flex-wrap items-center gap-1">
                      {data.readers.map((reader) => {
                        const { icon: Icon, color } = READER_ICON[reader.id]
                        return (
                          <WorkflowChip key={reader.id} label={`${reader.name} · ${reader.status}`} color={color} muted={reader.muted}>
                            <Icon className="h-[13px] w-[13px]" strokeWidth={2.4} />
                          </WorkflowChip>
                        )
                      })}
                    </span>
                  </MetadataListItem>
                </MetadataList>
              </div>
            </section>

            {mix.length > 0 ? (
              <section className="flex flex-col gap-2.5" aria-label="What it knows, by area">
                <SectionLabel right={areaFilter ? <button type="button" className="text-muted-foreground hover:text-foreground text-[11px]" onClick={() => setAreaFilter(null)}>Show all</button> : null}>
                  What it knows
                </SectionLabel>
                <div className="bg-muted flex h-2 w-full overflow-hidden rounded-full" aria-hidden="true">
                  {mix.map((row) => (
                    <span
                      key={row.area}
                      className={cn('h-full transition-opacity', areaFilter && areaFilter !== row.area && 'opacity-25')}
                      style={{ width: `${(row.count / data.approved.length) * 100}%`, backgroundColor: AREA_COLOR[row.area] }}
                    />
                  ))}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {mix.map((row) => (
                    <button
                      key={row.area}
                      type="button"
                      aria-pressed={areaFilter === row.area}
                      onClick={() => setAreaFilter((current) => (current === row.area ? null : row.area))}
                      className={cn(
                        'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors',
                        areaFilter === row.area ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                      )}
                    >
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: AREA_COLOR[row.area] }} aria-hidden="true" />
                      {MEMORY_AREA_LABEL[row.area]}
                      <span className="tabular-nums">{row.count}</span>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            <section className="flex flex-col gap-2" aria-label="Memories">
              <PanelTabs
                label="Which memories"
                value={tab}
                onChange={setTab}
                tabs={[
                  { id: 'review', label: 'Waiting', count: data.suggested.length, alert: true },
                  { id: 'kept', label: 'Kept', count: business.length },
                  { id: 'people', label: 'People', count: people.length },
                ]}
              />

              {shown.length ? (
                <ul className="divide-border flex flex-col divide-y">
                  {shown.map((memory) => (
                    <MemoryRow key={memory.id} memory={memory} waiting={tab === 'review'} />
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground px-1 py-6 text-center text-[12.5px]">
                  {tab === 'review'
                    ? 'Nothing waiting. New memories show up after tonight’s run, or press Learn now.'
                    : tab === 'people'
                      ? 'No notes about people yet. They come from chats and meetings with someone whose email you have.'
                      : areaFilter
                        ? `Nothing kept for ${MEMORY_AREA_LABEL[areaFilter]} yet.`
                        : 'Nothing kept yet. Keep a suggestion, or tell the Brain something below.'}
                </p>
              )}
            </section>
      </PanelBody>

      <TellTheBrain />
    </PanelShell>
  )
}

export function AreaSelect({ value, onChange }: { value: MemoryArea; onChange: (area: MemoryArea) => void }) {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as MemoryArea)}>
      <SelectTrigger className="h-8 w-[128px] text-xs" aria-label="Area">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: AREA_COLOR[value] }} aria-hidden="true" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {MEMORY_AREAS.map((area) => (
          <SelectItem key={area} value={area}>
            {MEMORY_AREA_LABEL[area]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function MemoryRow({ memory, waiting }: { memory: Memory; waiting?: boolean }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(memory.title)
  const [text, setText] = useState(memory.text)
  const [area, setArea] = useState<MemoryArea>(memory.area)
  // A memory typed in "Tell the Brain" takes its first words as the title: show the sentence once.
  const titleIsText = memory.text.startsWith(memory.title.replace(/…$/, ''))

  const run = (action: () => Promise<ActionResult>, success: string) =>
    startTransition(
      guardAction(async () => {
        const result = await action()
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        toast.success(success)
        setEditing(false)
        router.refresh()
      }),
    )

  const kept = 'Kept. Your assistants know it now.'

  if (editing) {
    return (
      <li className="flex flex-col gap-2 py-3">
        <Input value={title} maxLength={MEMORY_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} aria-label="Title" dir="auto" className="h-8 text-[13px]" />
        <Textarea value={text} maxLength={MEMORY_TEXT_MAX} rows={3} onChange={(e) => setText(e.target.value)} aria-label="Memory" dir="auto" className="text-[13px]" />
        <div className="flex flex-wrap items-center gap-2">
          <AreaSelect value={area} onChange={setArea} />
          <Button size="sm" className="h-8" onClick={() => run(() => keepMemory({ id: memory.id, title, text, area }), waiting ? kept : 'Saved')} disabled={pending}>
            {waiting ? 'Keep' : 'Save'}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-8"
            disabled={pending}
            onClick={() => {
              setTitle(memory.title)
              setText(memory.text)
              setArea(memory.area)
              setEditing(false)
            }}
          >
            Cancel
          </Button>
        </div>
      </li>
    )
  }

  return (
    <li className="group flex gap-3 py-3">
      <span className="mt-[7px] h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: AREA_COLOR[memory.area] }} title={MEMORY_AREA_LABEL[memory.area]} aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <p className="text-foreground text-[13.5px] font-semibold tracking-[-0.015em]" dir="auto">
            {titleIsText ? memory.text : memory.title}
          </p>
          <p className="text-muted-foreground text-[11px]">
            {MEMORY_AREA_LABEL[memory.area]}
            {memory.sourceLabel ? ` · ${memory.sourceLabel}` : ''}
          </p>
        </div>
        {titleIsText ? null : (
          <p className="text-muted-foreground text-[12.5px] leading-relaxed" dir="auto">
            {memory.text}
          </p>
        )}
        {memory.personEmail ? <p className="text-muted-foreground text-[11px]">About {memory.personEmail}</p> : null}
        {memory.replacesTitle ? <p className="text-[11px] text-amber-600 dark:text-amber-400">Replaces “{memory.replacesTitle}” when kept</p> : null}
        <div className="mt-1 flex flex-wrap gap-1.5">
          {waiting ? (
            <Button size="sm" className="h-7 px-3 text-xs" onClick={() => run(() => keepMemory({ id: memory.id }), kept)} disabled={pending}>
              Keep
            </Button>
          ) : null}
          <Button size="sm" variant="outline" className="h-7 px-3 text-xs" onClick={() => setEditing(true)} disabled={pending}>
            Edit
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-3 text-xs"
            onClick={() => run(() => forgetMemory({ id: memory.id }), waiting ? 'Discarded' : 'Forgotten')}
            disabled={pending}
          >
            {waiting ? 'Discard' : 'Forget'}
          </Button>
        </div>
      </div>
    </li>
  )
}

/**
 * The footer: tell the Brain something directly. Kept at once. Enter saves, Shift+Enter adds a line.
 * A department's popup passes its own area, so the note lands there.
 */
export function TellTheBrain({ area: fixedArea, placeholder }: { area?: MemoryArea; placeholder?: string } = {}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [text, setText] = useState('')
  const [area, setArea] = useState<MemoryArea>(fixedArea ?? 'sales')

  const submit = () => {
    if (text.trim().length < 3 || pending) return
    startTransition(
      guardAction(async () => {
        const result = await addMemory({ text, area })
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        toast.success('Kept. Your assistants know it now.')
        setText('')
        router.refresh()
      }),
    )
  }

  return (
    <form
      className="bg-muted/30 flex flex-col gap-2 border-t px-5 py-3.5"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <label htmlFor={`tell-the-brain-${fixedArea ?? "all"}`} className="text-muted-foreground text-[10.5px] font-semibold tracking-[0.12em] uppercase">
        Tell the Brain
      </label>
      <Textarea
        id={`tell-the-brain-${fixedArea ?? "all"}`}
        value={text}
        maxLength={MEMORY_TEXT_MAX}
        rows={2}
        dir="auto"
        placeholder={placeholder ?? 'We no longer offer same-day delivery on weekends.'}
        className="min-h-[56px] resize-none text-[13px]"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            submit()
          }
        }}
      />
      <div className="flex items-center justify-between gap-2">
        {fixedArea ? <span className="text-muted-foreground text-[11.5px]">Saved under {MEMORY_AREA_LABEL[fixedArea]}</span> : <AreaSelect value={area} onChange={setArea} />}
        <Button type="submit" size="sm" className="h-8" disabled={pending || text.trim().length < 3}>
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
          Remember this
        </Button>
      </div>
    </form>
  )
}
