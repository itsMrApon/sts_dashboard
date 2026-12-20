import { cn } from '@/lib/utils'

/**
 * The lead's cards in Messages (Approve to approach, Call guide, Send a project) sit in the chat
 * as tool cards, so their insides use the chat's own tokens (chatcn), not the old page's boxes.
 * The variables come with the tool-call card, which is always on screen around these.
 */

/** A small label, like a tool card's "Input" / "Output". */
export const cardLabel = 'text-[0.75rem]/[1rem] font-medium text-(color:--chatcn-fg-subtle)'

/** Helper text under a control. */
export const cardHint = 'text-[0.75rem]/[1rem] text-(color:--chatcn-fg-subtle)'

/** A filled block of text, like a tool card's output. */
export const cardInset = 'rounded-(--chatcn-radius-md) bg-(color:--chatcn-inset) px-3 py-2 text-[0.875rem]/[1.25rem]'

/** A text field or select. */
export const cardField =
  'w-full rounded-(--chatcn-radius-md) border border-(color:--chatcn-border) bg-(color:--chatcn-inset) px-3 py-2 text-[0.875rem]/[1.25rem] text-(color:--chatcn-fg) outline-none placeholder:text-(color:--chatcn-fg-faint) focus-visible:border-(color:--chatcn-border-strong) disabled:opacity-50'

/** One of several choices (how to reach them, priority, an estimate). */
export const cardChoice = (on: boolean) =>
  cn(
    'rounded-(--chatcn-radius-md) border px-3 py-1.5 text-left text-[0.875rem]/[1.25rem] transition-colors disabled:opacity-50',
    on
      ? 'border-(color:--chatcn-border-strong) bg-(color:--chatcn-fill-hover) text-(color:--chatcn-fg)'
      : 'border-(color:--chatcn-border) text-(color:--chatcn-fg-muted) hover:bg-(color:--chatcn-alpha-100)',
  )

/** A button: the main step filled, the rest outlined, quiet ones with no border. */
export const cardButton = (kind: 'primary' | 'outline' | 'ghost' = 'outline') =>
  cn(
    'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full px-3.5 text-[0.8125rem] font-medium whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-3.5',
    kind === 'primary' && 'bg-(color:--chatcn-primary) text-(color:--chatcn-primary-fg) hover:bg-(color:--chatcn-primary-hover)',
    kind === 'outline' && 'border border-(color:--chatcn-border) text-(color:--chatcn-fg) hover:bg-(color:--chatcn-fill-hover)',
    kind === 'ghost' && 'text-(color:--chatcn-fg-muted) hover:bg-(color:--chatcn-fill-hover) hover:text-(color:--chatcn-fg)',
  )
