'use client'

import { useEffect, useState } from 'react'
import { PanelLeftClose, PanelLeftOpen, Plus, Search, X } from 'lucide-react'
import type { AssistantSummary } from '@/actions/assistants'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ASSISTANT_SERVICE_META } from '@/lib/agents/assistantServices'
import { cn } from '@/lib/utils'
import { RAIL_COOKIE } from './railCookie'

type Props = {
  assistants: AssistantSummary[]
  activeId: string | null
  /** Saved state from the cookie; phones always show the full list. */
  initialCollapsed: boolean
  onOpen: (assistant: AssistantSummary) => void
  onCreate: () => void
  onDelete: (assistant: AssistantSummary) => void
  /** Phones: back to the open assistant's canvas (unset when none is open). */
  onShowDetail?: () => void
}

function serviceLabel(assistant: AssistantSummary): string {
  return assistant.service ? ASSISTANT_SERVICE_META[assistant.service].label : 'Main'
}

function statusLine(assistant: AssistantSummary): string {
  if (assistant.service === 'project') return `${serviceLabel(assistant)} · ${assistant.project?.title ?? 'project deleted'}`
  if (assistant.inUse.length === 0) return `${serviceLabel(assistant)} · off`
  return `${serviceLabel(assistant)} · runs ${assistant.inUse.map((service) => ASSISTANT_SERVICE_META[service].label).join(', ')}`
}

/** First letter or digit of the name (Unicode-aware, so Bangla names get their own letter). */
function initial(name: string): string {
  const match = name.match(/[\p{L}\p{N}]/u)
  return match ? match[0].toUpperCase() : '?'
}

// The workflow's own look (its config stack), so the rail and the canvas read as one surface.
const ACCENT = 'text-[oklch(0.68_0.19_293)]'
const SURFACE = 'bg-[color-mix(in_srgb,var(--card)_94%,oklch(0.68_0.19_293))]'
const ACTIVE = 'bg-[color-mix(in_srgb,oklch(0.68_0.19_293)_15%,var(--card))] shadow-[inset_2px_0_0_oklch(0.68_0.19_293)]'
const MONO = 'font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground'
/** Same height as the workflow's header, so the line under both runs straight across. */
const TOP_ROW = 'flex h-[66px] shrink-0 items-center border-b border-border'

function LiveDot({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'h-1.5 w-1.5 shrink-0 rounded-full',
        on ? 'bg-[oklch(0.76_0.15_162)] shadow-[0_0_0_3px_color-mix(in_srgb,oklch(0.76_0.15_162)_20%,transparent)]' : 'bg-border',
      )}
    />
  )
}

function writeCookie(collapsed: boolean) {
  document.cookie = `${RAIL_COOKIE}=${collapsed ? 'collapsed' : 'open'}; path=/ai-agents; max-age=31536000; samesite=lax`
}

/**
 * The assistants list, drawn like the workflow's config stack: a 256px panel of rows, or a 52px
 * strip of letter tiles. The state is remembered in a cookie; `[` toggles it from anywhere on the
 * page outside a text field.
 */
export function AssistantRail({ assistants, activeId, initialCollapsed, onOpen, onCreate, onDelete, onShowDetail }: Props) {
  const [collapsed, setCollapsed] = useState(initialCollapsed)
  const [query, setQuery] = useState('')

  const toggle = (next: boolean) => {
    setCollapsed(next)
    writeCookie(next)
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '[' || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return
      event.preventDefault()
      setCollapsed((current) => {
        writeCookie(!current)
        return !current
      })
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const needle = query.trim().toLowerCase()
  const shown = needle ? assistants.filter((assistant) => assistant.name.toLowerCase().includes(needle)) : assistants
  const live = assistants.filter((assistant) => assistant.inUse.length > 0).length

  return (
    <div
      className={cn(
        'flex h-full min-h-0 w-full flex-col transition-[width] duration-200 ease-out motion-reduce:transition-none md:border-r md:border-border',
        SURFACE,
        collapsed ? 'md:w-[52px]' : 'md:w-64',
      )}
    >
      {/* The full list (always on phones). */}
      <div className={cn('flex min-h-0 flex-1 flex-col', collapsed && 'md:hidden')}>
        <div className={cn(TOP_ROW, 'justify-between gap-2 px-3.5')}>
          <div className="min-w-0">
            <h2 className="text-[13px] font-semibold tracking-tight">Your assistants</h2>
            <p className={MONO}>
              {assistants.length} total · {live} live
            </p>
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => toggle(true)}
                aria-label="Collapse assistants"
                className="hidden h-8 w-8 items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:flex"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">
              Collapse <kbd className="ml-1 rounded bg-background/20 px-1 font-mono">[</kbd>
            </TooltipContent>
          </Tooltip>
          {/* Phones: the list and the canvas take turns; this flips back to the open assistant. */}
          {onShowDetail ? (
            <button
              type="button"
              onClick={onShowDetail}
              aria-label="Show open assistant"
              title="Show open assistant"
              className="grid h-9 w-9 shrink-0 place-items-center bg-[oklch(0.68_0.19_293)] text-white transition-[filter] hover:brightness-110 md:hidden"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {assistants.length > 3 ? (
            <label className="relative block border-b border-border">
              <Search className="absolute left-3.5 top-3 h-3.5 w-3.5 text-muted-foreground" aria-hidden />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search"
                aria-label="Search assistants"
                className="h-10 w-full bg-transparent pl-8 pr-3 text-xs outline-none focus-visible:bg-card"
              />
            </label>
          ) : null}

          <p className={cn(MONO, 'border-b border-border px-3.5 pb-2 pt-3.5')}>Assistants</p>
          <ul className="flex flex-col">
            {shown.map((assistant) => {
              const active = assistant.id === activeId
              return (
                <li key={assistant.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => onOpen(assistant)}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex w-full items-center gap-2.5 border-b border-border bg-card px-3.5 py-3 text-left transition-colors hover:bg-[color-mix(in_srgb,oklch(0.68_0.19_293)_8%,var(--card))]',
                      active && ACTIVE,
                    )}
                  >
                    <span className={cn('grid h-[26px] w-[26px] shrink-0 place-items-center border border-border text-xs font-bold', ACCENT)} aria-hidden>
                      {initial(assistant.name)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate text-xs font-semibold">{assistant.name}</strong>
                      <small className="block truncate font-mono text-[9px] uppercase tracking-[0.09em] text-muted-foreground">{statusLine(assistant)}</small>
                    </span>
                    <LiveDot on={assistant.inUse.length > 0} />
                    <b className={cn('text-base font-normal leading-none', ACCENT, !assistant.isBusinessAddress && 'group-hover:opacity-0')} aria-hidden>
                      ›
                    </b>
                  </button>
                  {/* The business-address assistant can't be deleted (public links hang off it). */}
                  {assistant.isBusinessAddress ? null : (
                    <button
                      type="button"
                      onClick={() => onDelete(assistant)}
                      aria-label={`Delete ${assistant.name}`}
                      title="Delete assistant"
                      className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              )
            })}
            {shown.length === 0 ? (
              <li className="border-b border-border px-3.5 py-5 text-center text-xs text-muted-foreground">
                {query ? 'No assistant matches.' : 'No assistants yet.'}
                {/* "+ Add assistant" lives in the canvas header; with no assistant there is no canvas. */}
                {assistants.length === 0 ? (
                  <button
                    type="button"
                    onClick={onCreate}
                    className="mx-auto mt-3 flex items-center gap-1.5 bg-[oklch(0.68_0.19_293)] px-3 py-2 text-xs font-medium text-white transition-[filter] hover:brightness-110"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden />
                    Add assistant
                  </button>
                ) : null}
              </li>
            ) : null}
          </ul>
        </div>
      </div>

      {/* Collapsed strip of letter tiles (md+ only). */}
      {collapsed ? (
        <div className="hidden min-h-0 flex-1 flex-col items-center md:flex">
          <div className={cn(TOP_ROW, 'w-full justify-center')}>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => toggle(false)}
                  aria-label="Expand assistants"
                  className="grid h-8 w-8 place-items-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <PanelLeftOpen className="h-4 w-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">
                Expand <kbd className="ml-1 rounded bg-background/20 px-1 font-mono">[</kbd>
              </TooltipContent>
            </Tooltip>
          </div>
          <nav aria-label="Assistants" className="flex min-h-0 w-full flex-1 flex-col items-center gap-2 overflow-y-auto py-2.5">
            <span className="rotate-180 font-mono text-[9px] uppercase tracking-[0.18em] text-muted-foreground [writing-mode:vertical-rl]" aria-hidden>
              Assistants
            </span>
            {assistants.map((assistant) => {
              const active = assistant.id === activeId
              return (
                <Tooltip key={assistant.id}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => onOpen(assistant)}
                      aria-label={`${assistant.name}: ${statusLine(assistant)}`}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'relative grid h-[34px] w-[34px] shrink-0 place-items-center border bg-card text-[13px] font-bold transition-colors',
                        active
                          ? 'border-[color-mix(in_srgb,oklch(0.68_0.19_293)_70%,transparent)] bg-[color-mix(in_srgb,oklch(0.68_0.19_293)_16%,var(--card))] text-foreground'
                          : cn('border-border', ACCENT),
                      )}
                    >
                      {initial(assistant.name)}
                      {assistant.inUse.length > 0 ? (
                        <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border-2 border-card bg-[oklch(0.76_0.15_162)]" />
                      ) : null}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="max-w-56">
                    <span className="block font-medium">{assistant.name}</span>
                    <span className="block opacity-70">{statusLine(assistant)}</span>
                  </TooltipContent>
                </Tooltip>
              )
            })}
          </nav>
        </div>
      ) : null}
    </div>
  )
}
