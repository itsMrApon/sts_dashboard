'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { AudioLines, KeyRound, PhoneCall } from 'lucide-react'
import { toast } from '@/lib/toast'
import { guardAction } from '@/lib/clientActionErrors'
import type { FeatureCard } from '@/components/ui/dev-tool-landing-page'
import { connectPhoneLine, disconnectPhoneLine, listPhoneNumbers, type PhoneSetupStatus } from '@/actions/phone'
import type { TwilioNumber } from '@/lib/phone/twilioApi'
import { CARD_GLOW, CardBody, CardHint, CardWarning, ChannelLanding } from '../../_components/ChannelLanding'
import { LandingField, landingButton, landingFieldClass } from '../../_components/IntegrationLanding'

type Props = { initialStatus: PhoneSetupStatus }

const TWILIO_CONSOLE = 'https://console.twilio.com'
const TWILIO_BUY_NUMBER = 'https://console.twilio.com/us1/develop/phone-numbers/manage/search'

/** Integrations → Phone: your own Twilio number, answered by your Voice AI. */
export function PhoneSetup({ initialStatus }: Props) {
  const [status, setStatus] = useState(initialStatus)
  const [accountSid, setAccountSid] = useState('')
  const [authToken, setAuthToken] = useState('')
  const [numbers, setNumbers] = useState<TwilioNumber[] | null>(null)
  const [numberSid, setNumberSid] = useState('')
  const [pending, startTransition] = useTransition()
  const line = status.line

  const findNumbers = () =>
    startTransition(
      guardAction(async () => {
        const result = await listPhoneNumbers({ accountSid, authToken })
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        setNumbers(result.numbers)
        const free = result.numbers.find((number) => !number.trunkSid)
        setNumberSid(free?.sid ?? '')
      }),
    )

  const connect = () =>
    startTransition(
      guardAction(async () => {
        const result = await connectPhoneLine({ accountSid, authToken, numberSid })
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        setStatus(result.status)
        setAuthToken('')
        setNumbers(null)
        toast.success('Your number is live. Call it to try.')
      }),
    )

  const disconnect = () =>
    startTransition(
      guardAction(async () => {
        const result = await disconnectPhoneLine()
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        setStatus((current) => ({ ...current, line: null }))
        toast.success('Phone line disconnected')
      }),
    )

  const features: FeatureCard[] = [
    {
      id: 'twilio',
      title: 'Twilio account',
      description: line
        ? 'Your Twilio account is connected. Twilio bills the call minutes to it.'
        : 'Copy the Account SID and Auth Token from the home page of the Twilio console, then find your numbers.',
      icon: KeyRound,
      accent: 'text-emerald-400',
      glow: CARD_GLOW.emerald,
      proof: {
        label: 'Twilio console',
        lines: [
          { text: 'Account SID: AC…', dim: false },
          { text: 'Auth Token: ••••••••', dim: true },
          { text: line ? 'mode: connected' : 'mode: none until pasted', dim: true },
        ],
      },
      extra: (
        <CardBody>
          {!status.sipReady ? (
            <CardWarning>
              Phone calls aren&apos;t switched on for this app yet. The admin needs to set LIVEKIT_SIP_URI (LiveKit → Settings → SIP URI).
            </CardWarning>
          ) : null}
          {line ? (
            <CardHint>Your keys are stored on this line. Disconnect it to use another account.</CardHint>
          ) : (
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault()
                findNumbers()
              }}
            >
              <LandingField label="Account SID" htmlFor="twilio-sid">
                <input
                  id="twilio-sid"
                  placeholder="AC…"
                  autoComplete="off"
                  value={accountSid}
                  onChange={(event) => setAccountSid(event.target.value)}
                  className={landingFieldClass}
                />
              </LandingField>
              <LandingField label="Auth Token" htmlFor="twilio-token">
                <input
                  id="twilio-token"
                  type="password"
                  autoComplete="off"
                  value={authToken}
                  onChange={(event) => setAuthToken(event.target.value)}
                  className={landingFieldClass}
                />
              </LandingField>
              <div className="flex flex-wrap items-center gap-3">
                <button type="submit" className={landingButton.primary} disabled={pending || !accountSid.trim() || !authToken.trim()}>
                  {pending && !numbers ? 'Looking…' : 'Find my numbers'}
                </button>
                <a href={TWILIO_CONSOLE} target="_blank" rel="noreferrer" className="text-xs text-zinc-400 underline hover:text-zinc-200">
                  Open the Twilio console
                </a>
              </div>
            </form>
          )}
        </CardBody>
      ),
    },
    {
      id: 'number',
      title: line ? 'Your number is live' : 'Your number',
      description: line
        ? line.voiceReady
          ? 'Call it from your phone to hear your assistant pick up.'
          : 'Calls reach this number, but your voice engine is missing a key, so they can’t be answered yet.'
        : 'Pick the number your Voice AI answers. While connected, calls to it go to your AI instead of its current Twilio call settings.',
      icon: PhoneCall,
      accent: 'text-amber-400',
      glow: CARD_GLOW.amber,
      proof: {
        label: 'Line',
        lines: [
          { text: line ? line.phoneNumber : 'number: not picked', dim: !line },
          { text: 'Twilio → SIP → Voice AI', dim: true },
          { text: line ? (line.voiceReady ? 'answering: yes' : 'answering: needs a key') : 'answering: no', dim: true },
        ],
      },
      extra: (
        <CardBody>
          {line ? (
            <>
              <p className="text-2xl font-semibold tracking-wide text-zinc-100">{line.phoneNumber}</p>
              {line.voiceReady ? null : (
                <CardWarning>
                  Add the missing key in{' '}
                  <Link href="/ai-agents/config" className="font-medium underline">
                    AI Agents → Config
                  </Link>
                  .
                </CardWarning>
              )}
              <button type="button" className={landingButton.danger} onClick={disconnect} disabled={pending}>
                Disconnect {line.phoneNumber}
              </button>
            </>
          ) : !numbers ? (
            <CardHint>Your Twilio numbers show up here after Find my numbers.</CardHint>
          ) : numbers.length === 0 ? (
            <CardHint>
              This account has no numbers yet.{' '}
              <a href={TWILIO_BUY_NUMBER} target="_blank" rel="noreferrer" className="text-zinc-200 underline">
                Buy one in Twilio
              </a>
              , then press Find my numbers again.
            </CardHint>
          ) : (
            <>
              <div role="radiogroup" aria-label="Twilio numbers" className="max-w-md space-y-2">
                {numbers.map((number) => {
                  const busy = Boolean(number.trunkSid)
                  return (
                    <label
                      key={number.sid}
                      className={
                        busy
                          ? 'flex cursor-not-allowed items-center gap-3 rounded-lg bg-[#0d0d0f] p-3 opacity-50'
                          : 'flex cursor-pointer items-center gap-3 rounded-lg bg-[#0d0d0f] p-3 ring-zinc-500 has-[:checked]:ring-1'
                      }
                    >
                      <input
                        type="radio"
                        name="twilio-number"
                        value={number.sid}
                        checked={numberSid === number.sid}
                        disabled={busy}
                        onChange={() => setNumberSid(number.sid)}
                        className="accent-zinc-100"
                      />
                      <span className="font-medium text-zinc-100">{number.phoneNumber}</span>
                      <span className="truncate text-zinc-500">
                        {busy ? 'Already on a SIP trunk' : number.friendlyName !== number.phoneNumber ? number.friendlyName : ''}
                      </span>
                    </label>
                  )
                })}
              </div>
              <button type="button" className={landingButton.primary} onClick={connect} disabled={pending || !numberSid || !status.sipReady}>
                {pending ? 'Connecting…' : 'Connect this number'}
              </button>
              <CardHint>Disconnect any time to put the number back.</CardHint>
            </>
          )}
        </CardBody>
      ),
    },
    {
      id: 'voice',
      title: 'Who answers',
      description:
        'The same assistant, voice and knowledge as on your website. Each call’s transcript is saved with your other voice calls.',
      icon: AudioLines,
      accent: 'text-rose-400',
      glow: CARD_GLOW.rose,
      proof: {
        label: 'Voice AI',
        lines: [
          { text: 'Services → Voice AI', dim: false },
          { text: 'assistant, voice, knowledge', dim: true },
          { text: 'transcripts: saved', dim: true },
        ],
      },
      extra: (
        <CardBody>
          <Link href="/services/speak" className={`inline-flex ${landingButton.light}`}>
            Open Voice AI
          </Link>
        </CardBody>
      ),
    },
  ]

  return <ChannelLanding kind="phone" connected={Boolean(line)} features={features} />
}
