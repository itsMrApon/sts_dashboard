'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createSts, type StsClient } from './core.js'
import { createWizardPlayer, type WizardPlayer } from './wizardPlayer.js'
import {
  StsError,
  type StsAnswer,
  type StsReview,
  type StsBusiness,
  type StsBusinessService,
  type StsChatLinks,
  type StsContactCard,
  type StsForm,
  type StsFormAnswer,
  type StsLiveSession,
  type StsOffer,
  type StsDoc,
  type StsSessionInfo,
  type StsWizard,
  type StsWizardStep,
} from './types.js'

const StsContext = createContext<StsClient | null>(null)

/** Wrap your site once. Every hook below talks to your STS-AI business through this client. */
export function StsProvider({ apiBase, siteKey, children }: { apiBase: string; siteKey: string; children: ReactNode }) {
  const client = useMemo(() => createSts({ apiBase, siteKey }), [apiBase, siteKey])
  return <StsContext.Provider value={client}>{children}</StsContext.Provider>
}

export function useSts(): StsClient {
  const client = useContext(StsContext)
  if (!client) throw new Error('Wrap your app in <StsProvider apiBase siteKey>')
  return client
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong'
}

/** Business name + which services are turned on. */
export function useStsInfo() {
  const client = useSts()
  const [info, setInfo] = useState<StsSessionInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    client
      .info()
      .then((value) => active && setInfo(value))
      .catch((err) => active && setError(errorMessage(err)))
    return () => {
      active = false
    }
  }, [client])
  return { info, error }
}

// ── Chat AI ────────────────────────────────────────────────────────────────

export type StsChatMessage = { id: string; role: 'user' | 'assistant'; content: string; links?: StsChatLinks }

export function useStsChat() {
  const client = useSts()
  const { info, error: infoError } = useStsInfo()
  const [messages, setMessages] = useState<StsChatMessage[]>([])
  const [status, setStatus] = useState<'idle' | 'thinking' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)
  const counter = useRef(0)
  const nextId = () => `m${(counter.current += 1)}`

  const send = useCallback(
    async (text: string) => {
      const message = text.trim()
      if (!message || status === 'thinking') return
      setMessages((current) => [...current, { id: nextId(), role: 'user', content: message }])
      setStatus('thinking')
      setError(null)
      try {
        const result = await client.chat.send(message)
        setMessages((current) => [...current, { id: nextId(), role: 'assistant', content: result.reply, links: result.links }])
        setStatus('idle')
      } catch (err) {
        setError(errorMessage(err))
        setStatus('error')
      }
    },
    [client, status],
  )

  /**
   * Sends a file the assistant asked for to the business, then tells the assistant it arrived.
   * Wire it to your attach button's file input (accept="application/pdf,image/*").
   */
  const attach = useCallback(
    async (file: File, documentId?: string) => {
      if (status === 'thinking') return
      setStatus('thinking')
      setError(null)
      try {
        const uploaded = await client.chat.attach(file, documentId)
        setStatus('idle')
        await send(uploaded.message)
      } catch (err) {
        setError(errorMessage(err))
        setStatus('error')
      }
    },
    [client, send, status],
  )

  const chat = info?.services.chat ?? null
  return {
    /** false when Chat AI is off in the dashboard. */
    available: Boolean(chat),
    greeting: chat?.greeting ?? '',
    suggestions: chat?.suggestions ?? [],
    maxMessageLength: chat?.maxMessageLength ?? 1000,
    /** Documents the assistant may ask for; show your attach button when this is not empty. */
    documentRequests: chat?.documentRequests ?? [],
    messages,
    send,
    attach,
    reset: () => setMessages([]),
    status,
    error: error ?? infoError,
  }
}

// ── Speak AI ───────────────────────────────────────────────────────────────

type SpeakState = 'idle' | 'connecting' | 'live' | 'ended' | 'error'

/** One line of live captions. `final` is false while the words are still coming in. */
export type StsCaption = { id: string; speaker: 'agent' | 'visitor'; text: string; final: boolean }

const MAX_CAPTIONS = 20
const LEVEL_INTERVAL_MS = 100

type SpeakRoom = {
  disconnect: () => Promise<void>
  localParticipant: { setMicrophoneEnabled: (enabled: boolean) => Promise<unknown> }
}

/**
 * Voice call over WebRTC (LiveKit is included in this package). Headless like the
 * chat: your designer builds the call button, mute button, captions and any animation.
 */
export function useStsSpeak() {
  const client = useSts()
  const [state, setState] = useState<SpeakState>('idle')
  const [isAgentSpeaking, setAgentSpeaking] = useState(false)
  const [muted, setMutedState] = useState(false)
  const [captions, setCaptions] = useState<StsCaption[]>([])
  /** The AI's voice loudness, 0 to 1, about ten times a second: drive an orb or bars with it. */
  const [agentLevel, setAgentLevel] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const roomRef = useRef<SpeakRoom | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const levelTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const audioEls = useRef<HTMLMediaElement[]>([])

  const stop = useCallback(async () => {
    if (timerRef.current) clearTimeout(timerRef.current)
    if (levelTimerRef.current) clearInterval(levelTimerRef.current)
    timerRef.current = null
    levelTimerRef.current = null
    const room = roomRef.current
    roomRef.current = null
    audioEls.current.forEach((el) => el.remove())
    audioEls.current = []
    setAgentSpeaking(false)
    setAgentLevel(0)
    setMutedState(false)
    if (room) await room.disconnect()
    setState((current) => (current === 'error' ? current : 'ended'))
  }, [])

  /** Mutes or unmutes the visitor's microphone during a call. */
  const setMuted = useCallback(async (value: boolean) => {
    const room = roomRef.current
    if (!room) return
    await room.localParticipant.setMicrophoneEnabled(!value)
    setMutedState(value)
  }, [])

  const upsertCaption = useCallback((caption: StsCaption) => {
    setCaptions((current) => {
      const index = current.findIndex((item) => item.id === caption.id)
      const next = index >= 0 ? current.map((item, i) => (i === index ? caption : item)) : [...current, caption]
      return next.slice(-MAX_CAPTIONS)
    })
  }, [])

  const start = useCallback(
    async (participantName?: string) => {
      if (roomRef.current) return
      setState('connecting')
      setError(null)
      setCaptions([])
      try {
        const [{ Room, RoomEvent, Track }, details] = await Promise.all([
          import('livekit-client'),
          client.speak.connect(participantName),
        ])
        const room = new Room()
        room.on(RoomEvent.TrackSubscribed, (track) => {
          if (track.kind !== Track.Kind.Audio) return
          const element = track.attach()
          element.style.display = 'none'
          document.body.appendChild(element)
          audioEls.current.push(element)
        })
        room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
          setAgentSpeaking(speakers.some((speaker) => speaker.identity !== room.localParticipant.identity))
        })
        room.on(RoomEvent.Disconnected, () => void stop())
        // The voice agent publishes what both sides say on the "lk.transcription" text stream.
        room.registerTextStreamHandler('lk.transcription', async (reader, participant) => {
          const attributes = reader.info.attributes ?? {}
          const id = attributes['lk.segment_id'] || reader.info.id
          const speaker = participant.identity === room.localParticipant.identity ? 'visitor' : 'agent'
          let text = ''
          for await (const chunk of reader) {
            text += chunk
            upsertCaption({ id, speaker, text, final: false })
          }
          upsertCaption({ id, speaker, text, final: true })
        })
        await room.connect(details.serverUrl, details.participantToken)
        await room.localParticipant.setMicrophoneEnabled(true)
        roomRef.current = room
        levelTimerRef.current = setInterval(() => {
          const agent = [...room.remoteParticipants.values()][0]
          setAgentLevel(agent ? Math.min(1, agent.audioLevel) : 0)
        }, LEVEL_INTERVAL_MS)
        setState('live')
        timerRef.current = setTimeout(() => void stop(), details.maxCallMinutes * 60_000)
      } catch (err) {
        setError(errorMessage(err))
        setState('error')
        await stop()
      }
    },
    [client, stop, upsertCaption],
  )

  useEffect(() => () => void stop(), [stop])

  return { state, start, stop, isAgentSpeaking, muted, setMuted, captions, agentLevel, error }
}

// ── Form ───────────────────────────────────────────────────────────────────

export function useStsForm() {
  const client = useSts()
  const [form, setForm] = useState<StsForm | null>(null)
  const [values, setValues] = useState<Record<string, StsFormAnswer>>({})
  const [consent, setConsent] = useState(false)
  const [status, setStatus] = useState<'loading' | 'ready' | 'submitting' | 'success' | 'error' | 'unavailable'>('loading')
  const [message, setMessage] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    client.form
      .schema()
      .then((schema) => {
        if (!active) return
        setForm(schema)
        setStatus('ready')
      })
      .catch((err) => {
        if (!active) return
        setStatus(err instanceof StsError && err.code === 'SERVICE_DISABLED' ? 'unavailable' : 'error')
        setMessage(errorMessage(err))
      })
    return () => {
      active = false
    }
  }, [client])

  const setValue = useCallback((fieldId: string, value: StsFormAnswer) => {
    setValues((current) => ({ ...current, [fieldId]: value }))
  }, [])

  const submit = useCallback(async () => {
    setStatus('submitting')
    setFieldError(null)
    try {
      setMessage(await client.form.submit(values, consent))
      setStatus('success')
      setValues({})
      setConsent(false)
    } catch (err) {
      setMessage(errorMessage(err))
      setFieldError(err instanceof StsError ? err.fieldId : null)
      setStatus('error')
    }
  }, [client, consent, values])

  return { form, values, setValue, consent, setConsent, submit, status, message, fieldError }
}

// ── Wizard ─────────────────────────────────────────────────────────────────

/**
 * Voice tour across your own page. Tag sections with `data-sts-step="…"`; style `[data-sts-active]`.
 * Each business has one wizard, so `slug` is optional.
 */
/**
 * The tour for the page the visitor is on (each page of your website has its own, set in
 * Support → Tour). In Next.js pass `usePathname()` so it follows client-side navigation; pass a
 * `slug` to play one tour anywhere. `wizard` stays null on a page with no tour.
 */
export function useStsWizard(slug?: string, pathname?: string) {
  const client = useSts()
  const [wizard, setWizard] = useState<StsWizard | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [step, setStep] = useState<StsWizardStep | null>(null)
  const [stepIndex, setStepIndex] = useState(-1)
  const [muted, setMutedState] = useState(false)
  const [progress, setProgress] = useState(0)
  const playerRef = useRef<WizardPlayer | null>(null)

  useEffect(() => {
    let active = true
    // Each page of your website has its own tour: the one for this page, unless you name one.
    client.wizard.reportPage(pathname)
    setWizard(null)
    ;(slug ? client.wizard.load(slug) : client.wizard.forPage(pathname))
      .then((value) => active && setWizard(value))
      .catch((err) => active && setError(errorMessage(err)))
    return () => {
      active = false
      // A new page has its own tour: the next start/follow makes a player for it.
      playerRef.current?.stop()
      playerRef.current = null
      setPlaying(false)
    }
  }, [client, slug, pathname])

  const makePlayer = useCallback(() => {
    if (!wizard) return null
    playerRef.current?.stop()
    const player = createWizardPlayer(wizard, {
      onStep: (current, index) => {
        setStep(current)
        setStepIndex(index)
        client.wizard.report(wizard.slug, 'step', current.id)
      },
      onSpeakingChange: setSpeaking,
      onProgress: setProgress,
      onEnd: () => {
        setPlaying(false)
        client.wizard.report(wizard.slug, 'finish')
      },
    })
    player.setMuted(muted)
    playerRef.current = player
    setPlaying(true)
    return player
  }, [client, muted, wizard])

  /** The tour leads: scrolls to each section and narrates it. Call from a click handler. */
  const start = useCallback(() => {
    makePlayer()?.start()
  }, [makePlayer])

  /**
   * The visitor leads: each section speaks when they scroll to it. Call from your "Start" or
   * "Sound on" button the first time. Call again after a client-side page change.
   */
  const follow = useCallback(() => {
    const player = playerRef.current ?? makePlayer()
    player?.follow()
  }, [makePlayer])

  /** The visitor's last answer to "sound on or off", remembered per tour in this browser. */
  const savedSound = useCallback((): 'on' | 'off' | null => {
    if (!wizard || typeof localStorage === 'undefined') return null
    try {
      const value = localStorage.getItem(`sts-tour-sound:${wizard.slug}`)
      return value === 'on' || value === 'off' ? value : null
    } catch {
      return null
    }
  }, [wizard])

  const rememberSound = useCallback(
    (choice: 'on' | 'off') => {
      if (!wizard || typeof localStorage === 'undefined') return
      try {
        localStorage.setItem(`sts-tour-sound:${wizard.slug}`, choice)
      } catch {
        // Private windows can refuse storage; the visitor is simply asked again next time.
      }
    },
    [wizard],
  )

  const stop = useCallback(() => {
    playerRef.current?.stop()
    setPlaying(false)
  }, [])

  /**
   * Plays one step from your own event (by id or `data-sts-step` name), e.g.
   * `window.addEventListener('pricing-open', () => tour.play('pricing'))`. Needs one click on the
   * page first for sound (any start/follow, or `unlock()`).
   */
  const play = useCallback(
    (stepName: string) => {
      const player = playerRef.current ?? makePlayer()
      return player?.play(stepName) ?? false
    },
    [makePlayer],
  )

  /** Call from any click so later `play()` calls can make sound. */
  const unlock = useCallback(() => {
    const player = playerRef.current ?? makePlayer()
    player?.unlock()
  }, [makePlayer])

  const setMuted = useCallback((value: boolean) => {
    setMutedState(value)
    playerRef.current?.setMuted(value)
  }, [])

  /** Call from a step's button (ctaLabel / ctaUrl): counts the click in your dashboard. */
  const clicked = useCallback(
    (clickedStep: StsWizardStep) => {
      if (wizard) client.wizard.report(wizard.slug, 'click', clickedStep.id)
    },
    [client, wizard],
  )

  return {
    wizard,
    ready: Boolean(wizard),
    clicked,
    start,
    follow,
    savedSound,
    rememberSound,
    stop,
    play,
    unlock,
    playing,
    speaking,
    step,
    stepIndex,
    caption: step?.narration ?? '',
    /** How much of `caption` has been said, 0 to 1: reveal it word by word if you like. */
    progress,
    muted,
    setMuted,
    error,
  }
}

// ── Business details ───────────────────────────────────────────────────────

export function useStsBusiness() {
  const client = useSts()
  const [business, setBusiness] = useState<StsBusiness | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    client.business
      .get()
      .then((value) => active && setBusiness(value))
      .catch((err) => active && setError(errorMessage(err)))
    return () => {
      active = false
    }
  }, [client])
  return { business, error }
}

/**
 * The business's own answers to the questions customers ask most, for an FAQ block your
 * designer styles. Pair each with `useStsChat().send(question)` for an "Ask more" button.
 */
export function useStsAnswers() {
  const client = useSts()
  const [answers, setAnswers] = useState<StsAnswer[]>([])
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    client.business
      .answers()
      .then((value) => active && setAnswers(value))
      .catch((err) => active && setError(errorMessage(err)))
      .finally(() => active && setReady(true))
    return () => {
      active = false
    }
  }, [client])
  return { answers, ready, error }
}

/** Reviews the business chose to show, for a reviews block your designer styles. */
export function useStsReviews() {
  const client = useSts()
  const [reviews, setReviews] = useState<StsReview[]>([])
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    client.business
      .reviews()
      .then((value) => active && setReviews(value))
      .catch((err) => active && setError(errorMessage(err)))
      .finally(() => active && setReady(true))
    return () => {
      active = false
    }
  }, [client])
  return { reviews, ready, error }
}

export type {
  StsChatLinks,
  StsForm,
  StsSessionInfo,
  StsWizard,
  StsWizardStep,
  StsBusiness,
  StsBusinessService,
  StsDoc,
  StsOffer,
  StsContactCard,
  StsLiveSession,
}
