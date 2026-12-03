'use client'

import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import Riffle from '@/components/ui/hairline-riffle'
import { PageViewport } from '@/components/ReusableComponent/PageViewport'
import { ConnectAgentButton } from '@/components/agent/ConnectAgentButton'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { MenuVertical } from '@/components/ui/menu-vertical'
import { LEAD_APP_INFO, LEAD_APP_KINDS, type LeadAppKind } from '@/lib/leads/import/leadAppInfo'
import { PARTNER_PRESETS } from '@/lib/partners/partnerPresets'
import { normalizePartnerKind } from '@/lib/tenants/tenantServices'
import { PartnerLogo } from './PartnerLogos'

export type ConnectedPartnerOption = { id: string; kind: string; label: string }

type Props = {
  workspaceId: string | null
  connectedPartners?: ConnectedPartnerOption[]
  /** The creator's Telegram bot is set up and linked to a chat. */
  telegramLinked?: boolean
  /** The creator's Twilio number is answered by their Voice AI. */
  phoneNumber?: string | null
  leadSources?: { fathomOk: boolean; googleOk: boolean; gcalLinked: boolean; serperOk: boolean }
  /** The creator's own Twenty, listmonk and Mautic, by address when connected. */
  leadApps?: Record<LeadAppKind, string | null>
  /** Inngest and trigger.dev, which run everyone's cron jobs (every creator sees it; owners manage it). `status` names the active one when it is set up. */
  cronJobs?: { status: string | null } | null
  /** The creator's WhatsApp number when connected ("Connected" when Kapso gave no number). */
  whatsApp?: string | null
  instagram?: string | null
  email?: string | null
}

/** The app's purple (the active nav tile), for the menu's hover arrow and label. */
const MENU_ACCENT = '#a76ef6'

type Item = { title: string; description: string; href: string; status: string | null; logo: ReactNode }
type Folder = { key: string; label: string; hint: string; items: Item[]; note?: ReactNode }

function introKind(kind: string): string {
  const normalized = normalizePartnerKind(kind)
  return normalized === 'custom' || normalized.startsWith('custom:') ? 'custom' : normalized
}

/**
 * /integrations: the same folder tray as /lead, /social and /services. One folder per group
 * (Channels, Connectors, Partner apps); a folder opens its
 * list, each row going to that integration's page. The partner assistant lives in Messages.
 */
export function IntegrationsFolders({
  workspaceId,
  connectedPartners = [],
  telegramLinked = false,
  phoneNumber = null,
  leadSources,
  leadApps,
  cronJobs = null,
  whatsApp = null,
  instagram = null,
  email = null,
}: Props) {
  const [pulled, setPulled] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const connectedKinds = new Set(connectedPartners.map((partner) => introKind(partner.kind)))
  const partnersHref = (kind: string) => {
    const params = new URLSearchParams({ kind })
    if (workspaceId) params.set('tenantId', workspaceId)
    return `/integrations/partners?${params.toString()}`
  }

  const folders: Folder[] = [
    {
      key: 'channels',
      label: 'Channels',
      hint: 'where customers reach you',
      items: [
        { title: 'Telegram', description: 'Buyer chats on your phone or in a team group, answered from Telegram', href: '/integrations/telegram', status: telegramLinked ? 'Connected' : null, logo: <PartnerLogo kind="telegram" /> },
        { title: 'Phone', description: phoneNumber ? `Your Voice AI answers ${phoneNumber}` : 'Your Voice AI answers calls to your own Twilio number', href: '/integrations/phone', status: phoneNumber ? 'Connected' : null, logo: <PartnerLogo kind="twilio" /> },
        { title: 'WhatsApp', description: whatsApp ? `Your Chat AI answers ${whatsApp}` : 'Your Chat AI answers your own WhatsApp number (Kapso)', href: '/integrations/whatsapp', status: whatsApp ? 'Connected' : null, logo: <PartnerLogo kind="whatsapp" /> },
        { title: 'Instagram', description: instagram ? `Comment keywords on @${instagram} send a DM and make a lead` : 'Comment a keyword, get a DM: commenters become leads', href: '/integrations/instagram', status: instagram ? 'Connected' : null, logo: <PartnerLogo kind="instagram" /> },
        { title: 'Email', description: email ? `Form answers, reviews and reminders send from ${email}` : 'Send form answers, review requests and reminders from your own address', href: '/integrations/email', status: email ? 'Connected' : null, logo: <PartnerLogo kind="email" /> },
      ],
    },
    {
      key: 'leads',
      label: 'Connectors',
      hint: 'your accounts sts-ai connects to: calls, calendar, maps',
      items: [
        { title: 'Fathom', description: 'Recorded calls and their summaries come in as leads', href: '/integrations/fathom', status: leadSources?.fathomOk ? 'Connected' : null, logo: <PartnerLogo kind="fathom" /> },
        { title: 'Google OAuth', description: 'Link Google Calendar and schedule Meet calls with leads', href: '/integrations/google', status: leadSources?.gcalLinked ? 'Calendar linked' : leadSources?.googleOk ? 'Saved' : null, logo: <PartnerLogo kind="google" /> },
        { title: 'Serper', description: 'Find businesses on Google Maps for your outreach', href: '/integrations/serper', status: leadSources?.serperOk ? 'Connected' : null, logo: <PartnerLogo kind="serper" /> },
        // Inngest (primary) and trigger.dev (backup) run every creator's jobs; owners manage them.
        ...(cronJobs
          ? [{ title: 'Cron jobs', description: "Inngest runs every creator's scheduled jobs; trigger.dev is the backup", href: '/integrations/cron-jobs', status: cronJobs.status, logo: <PartnerLogo kind="trigger" /> }]
          : []),
      ],
    },
    {
      key: 'partners',
      label: 'Partner apps',
      hint: 'apps sts-ai calls while it works',
      note: workspaceId ? (
        'Ask them anything from the partner assistant, pinned in Messages (top right).'
      ) : (
        <>
          Partners attach to your Messages room.{' '}
          <Link href="/services" className="text-foreground font-medium underline">
            Create a room
          </Link>{' '}
          first, then come back to connect.
        </>
      ),
      items: [
        ...PARTNER_PRESETS.map((preset) => ({
          title: preset.label,
          description: preset.description,
          href: partnersHref(preset.kind),
          status: connectedKinds.has(preset.kind) ? 'Connected' : null,
          logo: <PartnerLogo kind={preset.kind} />,
        })),
        // The creator's own CRM and mailing apps: leads go in and out of them.
        ...LEAD_APP_KINDS.map((kind) => ({
          title: LEAD_APP_INFO[kind].label,
          description: LEAD_APP_INFO[kind].description,
          href: `/integrations/${kind}`,
          status: leadApps?.[kind] ? 'Connected' : null,
          logo: <PartnerLogo kind={kind} />,
        })),
      ],
    },
  ]

  const connectedCount = (folder: Folder) => folder.items.filter((item) => item.status).length
  const pulledFolder = folders.find((f) => f.key === pulled) ?? null
  const openFolder = folders.find((f) => f.key === open) ?? null

  return (
    <PageViewport bottomPad={16}>
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex shrink-0 justify-center">
          <ConnectAgentButton />
        </div>
        <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto overscroll-contain pb-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className="flex w-full max-w-xl flex-col items-center">
            <Riffle
              pageKeys
              aria-label="Integrations, as folders. Hover or use the arrow keys to pull one, then click or press Enter to open it."
              labels={folders.map((f) => f.label)}
              className="text-foreground w-full max-w-[min(28rem,50dvh)]"
              onRead={(text) => {
                const n = Number(text)
                setPulled(Number.isInteger(n) && n >= 1 ? (folders[n - 1]?.key ?? null) : null)
              }}
              onPick={(card) => {
                const folder = folders[card - 1]
                if (folder) setOpen(folder.key)
              }}
            />

            <p className="text-muted-foreground -mt-2 min-h-5 text-center text-sm" aria-hidden="true">
              {pulledFolder ? (
                <>
                  <span className="text-foreground font-medium">{pulledFolder.label}</span> · {pulledFolder.hint} ·{' '}
                  {connectedCount(pulledFolder)} of {pulledFolder.items.length} connected
                </>
              ) : (
                'Pull a folder to see what it opens'
              )}
            </p>

            {/* The same folders as buttons, for touch and keyboard. */}
            <ul className="mt-5 flex flex-wrap justify-center gap-2" aria-label="Integration groups">
              {folders.map((folder) => (
                <li key={folder.key}>
                  <button
                    type="button"
                    onClick={() => setOpen(folder.key)}
                    onMouseEnter={() => setPulled(folder.key)}
                    className={cn(
                      'border-border bg-background hover:bg-muted inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-[13px] font-medium transition-colors',
                      'focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none',
                      pulled === folder.key && 'border-foreground/40',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'size-1.5 rounded-full',
                        connectedCount(folder) > 0 ? 'bg-emerald-500' : 'bg-muted-foreground/40',
                      )}
                    />
                    {folder.label}
                    <span className="text-muted-foreground text-xs tabular-nums">
                      {connectedCount(folder)}/{folder.items.length}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <Dialog open={Boolean(openFolder)} onOpenChange={(next) => !next && setOpen(null)}>
        <DialogContent className="gap-5 border-0 sm:max-w-lg">
          {openFolder ? (
            <>
              <DialogHeader>
                <DialogTitle>{openFolder.label}</DialogTitle>
                <DialogDescription>{openFolder.note ?? `${openFolder.hint[0].toUpperCase()}${openFolder.hint.slice(1)}.`}</DialogDescription>
              </DialogHeader>
              {/* Big names that slide right with an arrow on hover; a green dot marks what's connected. */}
              {/* px-0: the hidden arrow sits just left of the labels, so they line up with the title. */}
              <div className="max-h-[60dvh] overflow-x-hidden overflow-y-auto py-1">
                <MenuVertical
                  color={MENU_ACCENT}
                  className="gap-3 px-0"
                  labelClassName="text-2xl font-semibold tracking-tight sm:text-3xl"
                  menuItems={openFolder.items.map((item) => ({
                    label: item.title,
                    href: item.href,
                    meta: item.status ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-500">
                        <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />
                        {item.status}
                      </span>
                    ) : null,
                  }))}
                />
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </PageViewport>
  )
}
