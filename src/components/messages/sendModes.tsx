'use client'

import type { ReactNode } from 'react'
import { Globe, LayoutTemplate, Mail, MailOpen, MessageCircle, NotebookPen, Smartphone, WandSparkles } from 'lucide-react'
import { AiAppLogoIcon } from './aiAppLogos'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import type { InboxSource } from '@/lib/messages/inbox'

/**
 * Where a message in the Messages box goes. Picked from the list on the box's mode button; it stays
 * picked while the chat is open and starts again at the default when another chat opens.
 *
 * - `habit`: Note habits, a rule about this customer saved in their private chat; their AI follows it.
 * - `channel`: sent to the customer from sts-ai on the channel in `via` (WhatsApp, email…).
 * - `wa-app` / `mail-app`: opens the creator's own WhatsApp or email app with the message.
 * - `claude` / `chatgpt` / `gemini`: opens that AI app with the message, to research or plan.
 *
 * A message starting with `@sts` goes to the creator's bot whatever is picked, never to the customer.
 */
export type SendMode = 'habit' | 'channel' | 'wa-app' | 'mail-app' | AiApp
export type AiApp = 'claude' | 'chatgpt' | 'gemini'

const AI_APPS: { id: AiApp; label: string }[] = [
  { id: 'claude', label: 'Claude' },
  { id: 'chatgpt', label: 'ChatGPT' },
  { id: 'gemini', label: 'Gemini' },
]

const CHANNEL_LABEL: Partial<Record<InboxSource, string>> = {
  whatsapp: 'WhatsApp',
  email: 'email',
  website: 'their website chat',
  offer: 'their project chat',
  instagram: 'Instagram',
}

export { isStsAsk, withoutSts } from '@/lib/sts/stsBot'

/** A number WhatsApp can open: with its country code (a + in front, or a WhatsApp number). */
export function internationalDigits(phone: string | null | undefined, fromWhatsApp = false): string | null {
  if (!phone) return null
  const digits = phone.replace(/\D/g, '')
  if (digits.length < 8 || digits.length > 15) return null
  return fromWhatsApp || phone.trim().startsWith('+') || phone.trim().startsWith('00') ? digits.replace(/^00/, '') : null
}

export function channelIcon(source: InboxSource, className = 'size-4'): ReactNode {
  if (source === 'whatsapp') return <MessageCircle className={className} />
  if (source === 'email') return <Mail className={className} />
  if (source === 'offer') return <LayoutTemplate className={className} />
  return <Globe className={className} />
}

export function modeIcon(mode: SendMode, via: InboxSource, className = 'size-4'): ReactNode {
  if (mode === 'habit') return <NotebookPen className={className} />
  if (mode === 'channel') return channelIcon(via, className)
  if (mode === 'wa-app') return <Smartphone className={className} />
  if (mode === 'mail-app') return <MailOpen className={className} />
  return <AiAppLogoIcon app={mode} className={className} />
}

/** What the box says while it is empty: where the message will go. */
export function modePlaceholder(mode: SendMode, input: { via: InboxSource; to: string | null; firstName: string }): string {
  const ask = ', or @sts to ask'
  if (mode === 'habit') return `Note a habit${ask}…`
  if (mode === 'wa-app') return `Opens your WhatsApp with this${ask}…`
  if (mode === 'mail-app') return `Opens your email app with this${ask}…`
  if (mode === 'channel') {
    if (input.via === 'email') return `Email to ${input.to ?? input.firstName}${ask}… (Cmd/Ctrl + Enter)`
    if (input.via === 'whatsapp') return `WhatsApp to ${input.firstName}${ask}…`
    return `Reply in ${CHANNEL_LABEL[input.via] ?? 'their chat'}${ask}…`
  }
  const app = AI_APPS.find((a) => a.id === mode)?.label ?? 'your AI'
  return `Opens ${app} with this${ask}…`
}

/** The send button's name: what pressing it does. */
export function sendLabel(mode: SendMode, via: InboxSource, sts: boolean): string {
  if (sts) return 'Ask sts'
  if (mode === 'habit') return 'Save habit'
  if (mode === 'wa-app') return 'Open in WhatsApp'
  if (mode === 'mail-app') return 'Open in your email app'
  if (mode === 'channel') return via === 'email' ? 'Send email' : `Send on ${CHANNEL_LABEL[via] ?? 'their chat'}`
  return `Open in ${AI_APPS.find((a) => a.id === mode)?.label ?? 'your AI'}`
}

/**
 * Opens the message outside sts-ai: the creator's own WhatsApp or email app, or their AI app.
 * Claude and ChatGPT take the message in the link; Gemini can't, so it is copied to paste.
 * Returns false when nothing could be opened.
 */
export function openOutside(mode: Exclude<SendMode, 'habit' | 'channel'>, text: string, to: { phone: string | null; email: string | null; subject: string }): boolean {
  const q = encodeURIComponent(text)
  if (mode === 'wa-app') {
    if (!to.phone) return false
    window.open(`https://wa.me/${to.phone}?text=${q}`, '_blank', 'noopener,noreferrer')
    return true
  }
  if (mode === 'mail-app') {
    if (!to.email) return false
    window.location.href = `mailto:${to.email}?subject=${encodeURIComponent(to.subject)}&body=${q}`
    return true
  }
  if (mode === 'claude') window.open(`https://claude.ai/new?q=${q}`, '_blank', 'noopener,noreferrer')
  else if (mode === 'chatgpt') window.open(`https://chatgpt.com/?q=${q}`, '_blank', 'noopener,noreferrer')
  else {
    // Copy while this page still has focus, then open Gemini.
    void navigator.clipboard
      ?.writeText(text)
      .then(() => toast.info('Copied', { description: 'Paste it in Gemini.' }))
      .catch(() => toast.error('Could not copy it. Copy the text, then paste it in Gemini.'))
    window.open('https://gemini.google.com/app', '_blank', 'noopener,noreferrer')
  }
  return true
}

export type ModeChannel = { source: InboxSource; canReply: boolean; note: string | null }

type Option = { key: string; label: string; icon: ReactNode; disabled?: boolean; hint?: string | null; onPick: () => void; picked?: boolean }

/**
 * The list on the box's mode button: Note habits, AI template, the channels to send on, the
 * creator's own apps, then the AI apps. Only what this chat can do is listed.
 */
export function SendModeMenu({
  mode,
  via,
  canNote,
  channels,
  waPhone,
  email,
  canTemplate,
  onMode,
  onTemplate,
}: {
  mode: SendMode
  via: InboxSource
  /** Note habits: any customer (their AI follows them). */
  canNote: boolean
  channels: ModeChannel[]
  /** Their number with its country code, for Open in my WhatsApp; null hides it. */
  waPhone: string | null
  /** A real address, for Open in my email app; null hides it. */
  email: string | null
  /** The AI can write a draft for this chat. */
  canTemplate: boolean
  onMode: (mode: SendMode, via?: InboxSource) => void
  onTemplate: () => void
}) {
  const groups: Option[][] = [
    canNote ? [{ key: 'habit', label: 'Note habits', icon: <NotebookPen />, onPick: () => onMode('habit'), picked: mode === 'habit' }] : [],
    canTemplate ? [{ key: 'template', label: 'AI template', icon: <WandSparkles />, onPick: onTemplate }] : [],
    channels.map((c) => ({
      key: `channel:${c.source}`,
      label: c.source === 'email' ? 'Send as email' : c.source === 'whatsapp' ? 'Send as WhatsApp' : `Send in ${CHANNEL_LABEL[c.source] ?? 'their chat'}`,
      icon: channelIcon(c.source),
      // WhatsApp past 24 hours still opens: the template picker shows there.
      hint: c.canReply ? null : c.note,
      onPick: () => onMode('channel', c.source),
      picked: mode === 'channel' && via === c.source,
    })),
    [
      ...(waPhone ? [{ key: 'wa-app', label: 'Open in my WhatsApp', icon: <Smartphone />, onPick: () => onMode('wa-app'), picked: mode === 'wa-app' }] : []),
      ...(email ? [{ key: 'mail-app', label: 'Open in my email app', icon: <MailOpen />, onPick: () => onMode('mail-app'), picked: mode === 'mail-app' }] : []),
    ],
    AI_APPS.map((app) => ({ key: app.id, label: `Ask ${app.label}`, icon: <AiAppLogoIcon app={app.id} />, onPick: () => onMode(app.id), picked: mode === app.id })),
  ].filter((group) => group.length > 0)

  return (
    <div role="listbox" aria-label="Send to" className="border-border bg-popover absolute right-0 bottom-full z-30 mb-2 max-h-[min(28rem,70vh)] w-64 overflow-y-auto rounded-xl border p-1 shadow-lg">
      {groups.map((group, index) => (
        <div key={group[0]!.key} className={cn(index > 0 && 'border-border mt-1 border-t pt-1')}>
          {group.map((option) => (
            <button
              key={option.key}
              type="button"
              role="option"
              aria-selected={Boolean(option.picked)}
              disabled={option.disabled}
              onClick={option.onPick}
              className={cn(
                'hover:bg-muted flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm disabled:opacity-50 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0',
                option.picked ? 'text-foreground font-medium' : 'text-muted-foreground',
              )}
            >
              {option.icon}
              <span className="min-w-0">
                <span className="block">{option.label}</span>
                {option.hint ? <span className="text-muted-foreground block text-xs font-normal">{option.hint}</span> : null}
              </span>
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}
