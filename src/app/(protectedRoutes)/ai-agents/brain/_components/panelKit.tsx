'use client'

import { useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { X, type LucideIcon } from 'lucide-react'
import { PlainControls } from '@/components/sakuga/SakugaScope'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { workflowSurface } from '@/components/ui/project-workflow-tree'
import { cn } from '@/lib/utils'

/** The pieces every popup over the Brain map shares, so Memory and the departments look like one set. */

/** Astryx's MetadataList reads these; point them at the app theme and the Brain map's type sizes. */
export const LIST_THEME = {
  '--color-text-primary': 'var(--foreground)',
  '--color-text-secondary': 'var(--muted-foreground)',
  '--text-body-size': '12.5px',
  '--text-body-leading': '1.45',
} as CSSProperties

const NARROW_QUERY = '(max-width: 520px)'
const subscribeNarrow = (callback: () => void) => {
  const query = window.matchMedia(NARROW_QUERY)
  query.addEventListener('change', callback)
  return () => query.removeEventListener('change', callback)
}

/** Phones: a slimmer label column so values don't wrap into three lines. */
export function useNarrow(): boolean {
  return useSyncExternalStore(subscribeNarrow, () => window.matchMedia(NARROW_QUERY).matches, () => false)
}

export function IconTile({ icon: Icon, color, size = 'sm' }: { icon: LucideIcon; color: string; size?: 'sm' | 'lg' }) {
  return (
    <span
      className={cn('flex shrink-0 items-center justify-center text-white shadow-sm', size === 'lg' ? 'h-9 w-9 rounded-[10px]' : 'h-[20px] w-[20px] rounded-[6px]')}
      style={{ backgroundColor: color }}
      aria-hidden="true"
    >
      <Icon className={size === 'lg' ? 'h-[18px] w-[18px]' : 'h-[11px] w-[11px]'} strokeWidth={2.4} />
    </span>
  )
}

export function SectionLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <p className="text-muted-foreground text-[10.5px] font-semibold tracking-[0.12em] whitespace-nowrap uppercase">{children}</p>
      {right}
    </div>
  )
}

const BADGE_TONE = {
  amber: 'bg-amber-500/12 text-amber-600 ring-amber-400/20 dark:text-amber-300',
  emerald: 'bg-emerald-500/12 text-emerald-600 ring-emerald-400/20 dark:text-emerald-300',
  muted: 'bg-muted text-muted-foreground ring-border',
} as const

export function PanelBadge({ tone, children }: { tone: keyof typeof BADGE_TONE; children: ReactNode }) {
  return <span className={cn('inline-flex h-[25px] items-center rounded-[7px] px-2.5 text-[10.5px] font-semibold ring-1', BADGE_TONE[tone])}>{children}</span>
}

/** The popup itself: same card surface as the map's cards. Its content unmounts when closed. */
export function PanelShell({
  open,
  onOpenChange,
  size = 'md',
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  size?: 'md' | 'lg'
  children: ReactNode
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        isHideCloseButton
        className={cn(
          workflowSurface,
          'flex max-h-[92dvh] w-[calc(100%-1rem)] flex-col gap-0 overflow-hidden rounded-2xl p-0',
          size === 'lg' ? 'max-w-[780px] sm:max-w-[780px]' : 'max-w-[680px] sm:max-w-[680px]',
        )}
      >
        {/* Plain controls, like the cards on the map. */}
        <PlainControls>{children}</PlainControls>
      </DialogContent>
    </Dialog>
  )
}

export function PanelHeader({
  icon,
  color,
  title,
  badge,
  description,
}: {
  icon: LucideIcon
  color: string
  title: string
  badge?: ReactNode
  description: ReactNode
}) {
  return (
    <header className="relative flex items-start gap-3 border-b px-5 pt-5 pb-4 pr-12">
      <DialogClose
        aria-label="Close"
        className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring absolute top-4 right-4 flex h-8 w-8 items-center justify-center rounded-lg transition-colors focus-visible:ring-2 focus-visible:outline-none"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </DialogClose>
      <IconTile icon={icon} color={color} size="lg" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <DialogTitle className="text-[17px] leading-tight font-semibold tracking-[-0.025em]">{title}</DialogTitle>
          {badge}
        </div>
        <DialogDescription className="text-muted-foreground mt-1 text-[12.5px]">{description}</DialogDescription>
      </div>
    </header>
  )
}

/** The scrolling middle of a popup. */
export function PanelBody({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div className="flex flex-col gap-5 px-5 py-4">{children}</div>
    </div>
  )
}

export type PanelTab<T extends string> = { id: T; label: string; count?: number; alert?: boolean }

/** Segmented tabs, as in Memory (Waiting / Kept / People). */
export function PanelTabs<T extends string>({ tabs, value, onChange, label }: { tabs: PanelTab<T>[]; value: T; onChange: (id: T) => void; label: string }) {
  return (
    <div className="bg-muted/60 flex gap-1 overflow-x-auto rounded-xl p-1" role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={value === tab.id}
          onClick={() => onChange(tab.id)}
          className={cn(
            'flex h-8 min-w-fit flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium whitespace-nowrap transition-colors',
            value === tab.id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {tab.label}
          {tab.count !== undefined ? (
            <span className={cn('text-[11px] tabular-nums', tab.alert && tab.count > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground')}>{tab.count}</span>
          ) : null}
        </button>
      ))}
    </div>
  )
}
