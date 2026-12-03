'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition, type ReactNode } from 'react'
import { AtSign, Info, Pause, Play, Plus, Trash2, Zap } from 'lucide-react'
import { toast } from '@/lib/toast'
import { Switch } from '@/components/ui/switch'
import type { FeatureCard } from '@/components/ui/dev-tool-landing-page'
import {
  deleteInstagramCampaign,
  disconnectInstagram,
  loadInstagramMedia,
  saveInstagramCampaign,
  setInstagramCampaignActive,
} from '@/actions/instagram'
import type { InstagramMedia } from '@/lib/instagram/graph'
import type { IntegrationSetupLink } from '@/lib/integrations/setupLinks'
import { guardAction } from '@/lib/clientActionErrors'
import { cn } from '@/lib/utils'
import { CARD_GLOW, CardBody, CardHint, CardWarning, ChannelLanding } from './ChannelLanding'
import { LandingField, landingButton, landingFieldClass } from './IntegrationLanding'

type Campaign = {
  id: string
  mediaId: string | null
  mediaCaption: string | null
  mediaThumb: string | null
  keywords: string[]
  matchMode: 'contains' | 'word'
  dmText: string
  linkUrl: string | null
  publicReply: string | null
  askContact: boolean
  active: boolean
  matchedCount: number
  sentCount: number
  contactsCount: number
}

type Props = {
  configured: boolean
  connection: { username: string | null; tokenExpiresAt: string | null; webhookSubscribed: boolean } | null
  campaigns: Campaign[]
  /** After the Instagram login: what went wrong, or that it worked. */
  notice: { tone: 'rose' | 'emerald'; text: string } | null
  setup: { links: IntegrationSetupLink[]; note?: string }
  /** Platform owners: the Meta app settings, shown in Good to know. */
  ownerDetails: ReactNode
}

const ICON_BUTTON = 'flex size-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-40'

const GOOD_TO_KNOW = [
  'One DM per comment, only on your own posts, within 7 days of the comment.',
  'If you used ManyChat on this account, disconnect it there first, or DMs fail.',
  'Commenters appear in Lead → List, labelled Instagram.',
]

const EMPTY_FORM = {
  mediaId: null as string | null,
  mediaCaption: null as string | null,
  mediaThumb: null as string | null,
  keywords: '',
  matchMode: 'contains' as 'contains' | 'word',
  dmText: 'Hi {username}! Thanks for your comment. Here are the details you asked for:',
  linkUrl: '',
  publicReply: 'Sent you a DM!',
  askContact: true,
}

/** Integrations → Instagram: comment a keyword, get a DM, become a lead. */
export function InstagramSettings({ configured, connection, campaigns, notice, setup, ownerDetails }: Props) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [form, setForm] = useState(EMPTY_FORM)
  const [formOpen, setFormOpen] = useState(false)
  const [media, setMedia] = useState<InstagramMedia[] | null>(null)

  const run = (action: () => ReturnType<typeof disconnectInstagram>, fallback: string, after?: () => void) =>
    startTransition(
      guardAction(async () => {
        const result = await action()
        if (result.ok) {
          toast.success(result.message ?? fallback)
          after?.()
          router.refresh()
        } else toast.error(result.error)
      }),
    )

  const openForm = () => {
    setForm(EMPTY_FORM)
    setFormOpen(true)
    startTransition(async () => {
      const result = await loadInstagramMedia()
      if (result.ok) setMedia(result.media)
      else toast.error(result.error)
    })
  }

  const live = campaigns.filter((campaign) => campaign.active)
  const features: FeatureCard[] = [
    {
      id: 'account',
      title: 'Account',
      description: connection
        ? `@${connection.username ?? 'your account'} is connected.${connection.webhookSubscribed ? '' : ' Comments are not arriving yet: reconnect.'}`
        : 'Connect an Instagram Business or Creator account. Instagram asks you to allow comments and messages.',
      icon: AtSign,
      accent: 'text-emerald-400',
      glow: CARD_GLOW.emerald,
      proof: {
        label: 'Instagram login',
        lines: [
          { text: 'comments + messages', dim: true },
          { text: connection ? `@${connection.username ?? 'connected'}` : 'account: none yet', dim: !connection },
          { text: connection?.webhookSubscribed ? 'comments: arriving' : 'comments: not yet', dim: true },
        ],
      },
      extra: (
        <CardBody>
          {notice ? <CardWarning tone={notice.tone}>{notice.text}</CardWarning> : null}
          {!configured ? (
            <CardWarning>
              Instagram needs the platform&apos;s Meta app keys on the server (INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET and
              INSTAGRAM_WEBHOOK_VERIFY_TOKEN). Ask the platform owner to add them.
            </CardWarning>
          ) : (
            <div className="flex flex-wrap gap-2">
              <a href="/api/instagram/connect" className={connection ? landingButton.secondary : landingButton.primary}>
                {connection ? 'Reconnect' : 'Connect Instagram'}
              </a>
              {connection ? (
                <button type="button" className={landingButton.danger} disabled={pending} onClick={() => run(() => disconnectInstagram(), 'Disconnected')}>
                  Disconnect
                </button>
              ) : null}
            </div>
          )}
        </CardBody>
      ),
    },
    {
      id: 'campaigns',
      title: 'Campaigns',
      description: 'Pick a post (or any post) and the keywords to watch for. Each match gets your DM, with an optional link and a public reply.',
      icon: Zap,
      accent: 'text-amber-400',
      glow: CARD_GLOW.amber,
      proof: {
        label: 'Comment → DM',
        lines: [
          { text: `campaigns: ${live.length} on`, dim: false },
          { text: `DMs sent: ${campaigns.reduce((sum, campaign) => sum + campaign.sentCount, 0)}`, dim: true },
          { text: `contacts: ${campaigns.reduce((sum, campaign) => sum + campaign.contactsCount, 0)}`, dim: true },
        ],
      },
      extra: (
        <CardBody>
          {!connection ? (
            <CardHint>Connect your account first.</CardHint>
          ) : (
            <>
              {!formOpen ? (
                <button type="button" className={landingButton.light} onClick={openForm}>
                  <span className="inline-flex items-center gap-1.5">
                    <Plus className="size-3.5" aria-hidden />
                    New campaign
                  </span>
                </button>
              ) : null}
          {formOpen ? (
            <form
              className="space-y-4 rounded-xl bg-[#0d0d0f] p-4"
              onSubmit={(event) => {
                event.preventDefault()
                run(() => saveInstagramCampaign(form), 'Campaign saved', () => setFormOpen(false))
              }}
            >
              <div className="space-y-2">
                <p className="text-[11px] font-medium tracking-wide text-zinc-500 uppercase">Which post</p>
                <div className="grid max-w-md grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, mediaId: null, mediaCaption: null, mediaThumb: null })}
                    className={cn('flex aspect-square items-center justify-center rounded-lg bg-zinc-900 text-xs text-zinc-400', !form.mediaId && 'ring-2 ring-zinc-300')}
                  >
                    Any post
                  </button>
                  {(media ?? []).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      title={item.caption ?? ''}
                      onClick={() => setForm({ ...form, mediaId: item.id, mediaCaption: item.caption, mediaThumb: item.thumbnail })}
                      className={cn('aspect-square overflow-hidden rounded-lg bg-zinc-900', form.mediaId === item.id && 'ring-2 ring-zinc-300')}
                    >
                      {item.thumbnail ? (
                        // eslint-disable-next-line @next/next/no-img-element -- Instagram CDN thumbnails
                        <img src={item.thumbnail} alt={item.caption ?? 'Post'} className="h-full w-full object-cover" />
                      ) : (
                        <span className="p-1 text-[10px]">{item.caption?.slice(0, 30) ?? 'Post'}</span>
                      )}
                    </button>
                  ))}
                </div>
                {media === null ? <CardHint>Loading your posts…</CardHint> : null}
              </div>
              <LandingField label="Keywords" htmlFor="ig-keywords">
                <input
                  id="ig-keywords"
                  dir="auto"
                  value={form.keywords}
                  onChange={(event) => setForm({ ...form, keywords: event.target.value })}
                  placeholder="PRICE, LINK, দাম"
                  className={landingFieldClass}
                />
                <label className="flex items-center gap-2 pt-1 text-xs text-zinc-500">
                  <input
                    type="checkbox"
                    checked={form.matchMode === 'word'}
                    onChange={(event) => setForm({ ...form, matchMode: event.target.checked ? 'word' : 'contains' })}
                  />
                  Whole word only (so &quot;price&quot; does not match &quot;priceless&quot;)
                </label>
              </LandingField>
              <LandingField label="The DM they get" htmlFor="ig-dm">
                <textarea
                  id="ig-dm"
                  rows={3}
                  dir="auto"
                  value={form.dmText}
                  onChange={(event) => setForm({ ...form, dmText: event.target.value })}
                  className={`${landingFieldClass} h-auto py-2 leading-relaxed`}
                />
                <CardHint>{'{username}'} becomes their Instagram name.</CardHint>
              </LandingField>
              <LandingField label="Link in the DM (optional)" htmlFor="ig-link">
                <input
                  id="ig-link"
                  value={form.linkUrl}
                  onChange={(event) => setForm({ ...form, linkUrl: event.target.value })}
                  placeholder="https://sudotechserve.com/o/your-offer"
                  className={landingFieldClass}
                />
              </LandingField>
              <LandingField label="Public reply under the comment (optional)" htmlFor="ig-public">
                <input
                  id="ig-public"
                  dir="auto"
                  value={form.publicReply}
                  onChange={(event) => setForm({ ...form, publicReply: event.target.value })}
                  className={landingFieldClass}
                />
              </LandingField>
              <label className="flex max-w-md items-center justify-between gap-3 rounded-lg bg-zinc-900 p-3 text-sm">
                <span>Ask for their email or WhatsApp in the DM, and add it to the lead</span>
                <Switch checked={form.askContact} onCheckedChange={(askContact) => setForm({ ...form, askContact })} />
              </label>
              <div className="flex gap-2">
                <button type="submit" className={landingButton.primary} disabled={pending}>
                  Save campaign
                </button>
                <button type="button" className={landingButton.secondary} onClick={() => setFormOpen(false)}>
                  Cancel
                </button>
              </div>
            </form>
          ) : null}

          {campaigns.length === 0 && !formOpen ? (
            <CardHint>No campaigns yet.</CardHint>
          ) : null}
          <ul className="space-y-2">
            {campaigns.map((campaign) => (
              <li key={campaign.id} className={cn('flex gap-3 rounded-xl bg-[#0d0d0f] p-3', !campaign.active && 'opacity-60')}>
                <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                  {campaign.mediaThumb ? (
                    // eslint-disable-next-line @next/next/no-img-element -- Instagram CDN thumbnails
                    <img src={campaign.mediaThumb} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <span className="flex h-full items-center justify-center text-[10px] text-zinc-500">Any post</span>
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm font-medium text-zinc-100" dir="auto">{campaign.keywords.join(', ')}</p>
                  <p className="line-clamp-2 text-xs text-zinc-400" dir="auto">{campaign.dmText}</p>
                  <p className="text-xs text-zinc-500">
                    {campaign.matchedCount} comments matched · {campaign.sentCount} DMs sent · {campaign.contactsCount} contacts
                  </p>
                </div>
                <div className="flex shrink-0 flex-col gap-1">
                  <button
                    type="button"
                    className={ICON_BUTTON}
                    disabled={pending}
                    aria-label={campaign.active ? 'Pause campaign' : 'Turn campaign on'}
                    onClick={() => run(() => setInstagramCampaignActive({ id: campaign.id, active: !campaign.active }), 'Saved')}
                  >
                    {campaign.active ? <Pause className="size-4" /> : <Play className="size-4" />}
                  </button>
                  <button
                    type="button"
                    className={ICON_BUTTON}
                    disabled={pending}
                    aria-label="Delete campaign"
                    onClick={() => run(() => deleteInstagramCampaign({ id: campaign.id }), 'Deleted')}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
            </>
          )}
        </CardBody>
      ),
    },
    {
      id: 'rules',
      title: 'Good to know',
      description: 'Instagram’s own limits, so a campaign never surprises you.',
      icon: Info,
      accent: 'text-rose-400',
      glow: CARD_GLOW.rose,
      proof: {
        label: 'Limits',
        lines: [
          { text: '1 DM per comment', dim: false },
          { text: 'own posts only', dim: true },
          { text: 'within 7 days', dim: true },
        ],
      },
      extra: (
        <CardBody>
          <ul className="max-w-md list-disc space-y-1 pl-5 text-zinc-400">
            {GOOD_TO_KNOW.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          {ownerDetails}
        </CardBody>
      ),
    },
  ]

  return <ChannelLanding kind="instagram" connected={Boolean(connection)} features={features} setup={setup} />
}
