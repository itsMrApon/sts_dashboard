'use client'

import { useEffect, useState, useTransition } from 'react'
import { Bell, Bot, MessagesSquare } from 'lucide-react'
import { toast } from '@/lib/toast'
import { guardAction } from '@/lib/clientActionErrors'
import { Switch } from '@/components/ui/switch'
import type { FeatureCard } from '@/components/ui/dev-tool-landing-page'
import {
  connectTelegramBot,
  disconnectTelegram,
  getTelegramSetup,
  sendTelegramTest,
  setTelegramEnabled,
  type TelegramSetupView,
} from '@/actions/telegram'
import { CARD_GLOW, CardBody, CardHint, CardWarning, ChannelLanding } from '../../_components/ChannelLanding'
import { landingButton, landingFieldClass } from '../../_components/IntegrationLanding'

type Props = { initialSetup: TelegramSetupView | null; publicAppUrl: boolean }

const ALERTS: { title: string; body: string }[] = [
  { title: 'New chat', body: 'Someone starts chatting on one of your projects.' },
  { title: 'Waiting for you', body: 'You took a chat over and the buyer wrote again.' },
  { title: 'Ready to buy', body: 'The AI showed a buyer the order button.' },
]

/** Integrations → Telegram: your own bot, the chat its alerts go to, and what they say. */
export function TelegramSetup({ initialSetup, publicAppUrl }: Props) {
  const [setup, setSetup] = useState(initialSetup)
  const [token, setToken] = useState('')
  const [changingChat, setChangingChat] = useState(false)
  const [pending, startTransition] = useTransition()
  const linked = Boolean(setup?.chatTitle) && !changingChat

  // While the creator is in Telegram linking a chat, check every few seconds whether it went through.
  const waitingForLink = Boolean(setup) && !linked
  const linkedBefore = setup?.linkedAt ?? null
  useEffect(() => {
    if (!waitingForLink) return
    const timer = window.setInterval(async () => {
      const next = await getTelegramSetup().catch(() => null)
      if (next?.linkedAt && next.linkedAt !== linkedBefore) {
        setSetup(next)
        setChangingChat(false)
        toast.success(`Linked to ${next.chatTitle}`)
      }
    }, 3000)
    return () => window.clearInterval(timer)
  }, [waitingForLink, linkedBefore])

  const connect = () =>
    startTransition(
      guardAction(async () => {
        const result = await connectTelegramBot({ token })
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        setToken('')
        setSetup(result.setup)
        toast.success(`@${result.setup.botUsername} is ready`)
      }),
    )

  const toggle = (enabled: boolean) =>
    startTransition(
      guardAction(async () => {
        const result = await setTelegramEnabled({ enabled })
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        setSetup((current) => (current ? { ...current, enabled } : current))
      }),
    )

  const test = () =>
    startTransition(
      guardAction(async () => {
        const result = await sendTelegramTest()
        if (result.ok) toast.success('Sent. Check Telegram.')
        else toast.error(result.error)
      }),
    )

  const disconnect = () =>
    startTransition(
      guardAction(async () => {
        const result = await disconnectTelegram()
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        setSetup(null)
        setChangingChat(false)
        toast.success('Telegram disconnected')
      }),
    )

  const features: FeatureCard[] = [
    {
      id: 'bot',
      title: 'Your bot',
      description: setup
        ? 'Your own Telegram bot sends the alerts. Replies you send it go into the buyer’s chat.'
        : 'Open @BotFather in Telegram, send /newbot, pick a name, and paste the token it sends you here.',
      icon: Bot,
      accent: 'text-emerald-400',
      glow: CARD_GLOW.emerald,
      proof: {
        label: 'BotFather',
        lines: [
          { text: '/newbot', dim: false },
          { text: 'token: 123456789:AA…', dim: true },
          { text: setup ? `bot: @${setup.botUsername}` : 'bot: none yet', dim: true },
        ],
      },
      extra: (
        <CardBody>
          {!publicAppUrl ? (
            <CardWarning>
              Telegram can only reach this app on a public https address. Set NEXT_PUBLIC_APP_URL to your live address to connect a bot.
            </CardWarning>
          ) : null}
          {setup ? (
            <>
              <p>
                Using <span className="font-medium text-zinc-100">@{setup.botUsername}</span>.
              </p>
              <button type="button" className={landingButton.danger} onClick={disconnect} disabled={pending}>
                Disconnect @{setup.botUsername}
              </button>
            </>
          ) : (
            <form
              className="flex max-w-md flex-col gap-2 sm:flex-row"
              onSubmit={(event) => {
                event.preventDefault()
                connect()
              }}
            >
              <input
                type="password"
                autoComplete="off"
                placeholder="123456789:AA..."
                value={token}
                onChange={(event) => setToken(event.target.value)}
                aria-label="Bot token"
                className={landingFieldClass}
              />
              <button type="submit" className={`${landingButton.primary} shrink-0`} disabled={pending || !token.trim() || !publicAppUrl}>
                {pending ? 'Connecting…' : 'Connect'}
              </button>
            </form>
          )}
        </CardBody>
      ),
    },
    {
      id: 'chat',
      title: 'Where alerts go',
      description: linked
        ? 'Alerts go to this chat. Add the bot to another group any time.'
        : 'Add the bot to your team group, or use a private chat with it. Telegram asks you to confirm, then this page updates by itself.',
      icon: MessagesSquare,
      accent: 'text-amber-400',
      glow: CARD_GLOW.amber,
      proof: {
        label: 'Alerts to',
        lines: [
          { text: linked && setup?.chatTitle ? setup.chatTitle : setup ? 'waiting for Telegram…' : 'connect your bot first', dim: !linked },
          { text: 'group or private chat', dim: true },
          { text: 'updates by itself', dim: true },
        ],
      },
      extra: (
        <CardBody>
          {!setup ? (
            <CardHint>Connect your bot first.</CardHint>
          ) : linked ? (
            <div className="flex flex-wrap items-center gap-3">
              <p>
                Alerts go to <span className="font-medium text-zinc-100">{setup.chatTitle}</span>.
              </p>
              <button type="button" className={landingButton.secondary} onClick={() => setChangingChat(true)}>
                Change chat
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <a href={setup.groupLinkUrl} target="_blank" rel="noreferrer" className={landingButton.light}>
                  Add to a group
                </a>
                <a href={setup.privateLinkUrl} target="_blank" rel="noreferrer" className={landingButton.secondary}>
                  Use a private chat
                </a>
                {changingChat ? (
                  <button type="button" className={landingButton.secondary} onClick={() => setChangingChat(false)}>
                    Cancel
                  </button>
                ) : null}
              </div>
              <CardHint>Waiting for Telegram…</CardHint>
            </>
          )}
        </CardBody>
      ),
    },
    {
      id: 'alerts',
      title: 'What you’ll get',
      description:
        'Reply to an alert (swipe it, or tap Reply) to answer the buyer. The AI waits while you talk; hand the chat back to the AI from the project’s buyers page.',
      icon: Bell,
      accent: 'text-rose-400',
      glow: CARD_GLOW.rose,
      proof: {
        label: 'Alerts',
        lines: ALERTS.map((alert, index) => ({ text: alert.title, dim: index > 0 })),
      },
      extra: (
        <CardBody>
          <ul className="max-w-md space-y-1.5">
            {ALERTS.map((alert) => (
              <li key={alert.title}>
                <span className="font-medium text-zinc-100">{alert.title}.</span> <span className="text-zinc-400">{alert.body}</span>
              </li>
            ))}
          </ul>
          {setup && linked ? (
            <div className="flex flex-wrap items-center gap-4 pt-1">
              <label className="flex items-center gap-2">
                <Switch checked={setup.enabled} onCheckedChange={toggle} disabled={pending} aria-label="Send alerts" />
                <span>{setup.enabled ? 'Alerts on' : 'Alerts off'}</span>
              </label>
              <button type="button" className={landingButton.light} onClick={test} disabled={pending || !setup.enabled}>
                Send a test
              </button>
            </div>
          ) : null}
        </CardBody>
      ),
    },
  ]

  return <ChannelLanding kind="telegram" connected={linked} features={features} />
}
