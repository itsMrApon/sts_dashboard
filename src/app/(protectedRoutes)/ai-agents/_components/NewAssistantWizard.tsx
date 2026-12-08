'use client'

import { useState, useTransition, type ReactNode } from 'react'
import { ArrowRight, Loader2, MessageSquare, Mic, ClipboardList, Compass, Mail, MessageCircle, X, type LucideIcon } from 'lucide-react'
import { toast } from '@/lib/toast'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { CARD_CHIP, CARD_GHOST, CARD_INPUT, CARD_PRIMARY, PALETTES, StepCard } from '@/components/ReusableComponent/StepCard'
import { createAssistantFromSteps } from '@/actions/assistants'
import { buildTourPageFromLink } from '@/actions/voiceWizard'
import { pageLabel } from '@/lib/wizard/tourPages'
import { BUILDING_LINE } from './TourPages'
import { ASSISTANT_SERVICE_META, CREATABLE_SERVICES, type SlotService } from '@/lib/agents/assistantServices'
import { ASSISTANT_GOALS, ASSISTANT_LANGUAGES, type AssistantGoal, type AssistantLanguage } from '@/lib/agents/personaPrompt'
import { TONES } from '@/lib/services/types'
import {
  DEFAULT_WHATSAPP_BEHAVIOUR,
  HAND_OFF_REASONS,
  OPENING_OPTION_CHARS,
  OPENING_OPTION_MAX,
  SALES_MODES,
  type HandOffReason,
  type WhatsAppBehaviour,
} from '@/lib/whatsapp/behaviour'
import { guardAction } from '@/lib/clientActionErrors'
import { cn } from '@/lib/utils'

/**
 * New assistant in cards, the same look as a new project: which service, its name and voice,
 * what it does, then create. The prompt is written from these answers and says only who the
 * assistant is; what it knows comes from the Brain when it replies.
 */

type Step = 'service' | 'name' | 'jobs' | 'opening' | 'sales' | 'handoff' | 'review'

/** WhatsApp gets three more cards (each one skippable: the defaults work, and the canvas changes them). */
const BASE_STEPS: Step[] = ['service', 'name', 'jobs']
const WHATSAPP_STEPS: Step[] = ['opening', 'sales', 'handoff']
const stepsFor = (service: SlotService | null): Step[] => [...BASE_STEPS, ...(service === 'whatsapp' ? WHATSAPP_STEPS : []), 'review']

const TITLES: Record<Step, [string, string]> = {
  service: ['Which', 'service?'],
  name: ['Name and', 'voice'],
  jobs: ['What it', 'does'],
  opening: ['First', 'reply'],
  sales: ['Sales and', 'leads'],
  handoff: ['Hand to', 'me when'],
  review: ['Ready to', 'go'],
}

const LINES: Record<Step, string> = {
  service: 'Each assistant does one job: a website service, or replies on WhatsApp or email. Projects get theirs on their own.',
  name: 'How it introduces itself and how it sounds.',
  jobs: 'Pick its jobs. It answers from your Brain, so no need to list prices or hours.',
  opening: 'A new number gets a hello by name and a short list to pick from, so nobody stares at “How can I help?”.',
  sales: 'Should it talk prices and sell? Every number becomes a lead either way.',
  handoff: 'When the chat should come to you. A reply from your phone always takes a chat over.',
  review: 'Check it over. You can change everything later.',
}

const ICONS: Record<SlotService, LucideIcon> = { chat: MessageSquare, voice: Mic, form: ClipboardList, tour: Compass, whatsapp: MessageCircle, email: Mail }

const CARD_OPTION =
  'flex items-start gap-3 rounded-xl border border-white/20 px-3.5 py-3 text-left transition-colors hover:bg-white/10 aria-pressed:border-white aria-pressed:bg-white aria-pressed:text-black'
const CARD_TEXTAREA =
  'min-h-20 w-full resize-y rounded-xl border border-white/20 bg-white/10 px-3.5 py-2.5 text-[15px] text-white placeholder:text-white/45 outline-none transition-colors focus:border-white/55 focus:bg-white/15'
const LABEL = 'text-xs font-medium uppercase tracking-wide text-white/60'

const defaultName = (businessName: string, service: SlotService) => `${businessName} ${ASSISTANT_SERVICE_META[service].label}`.slice(0, 80)

function CardToggle({ checked, onChange, label }: { checked: boolean; onChange: (next: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn('relative h-6 w-11 shrink-0 rounded-full border transition-colors', checked ? 'border-white bg-white' : 'border-white/40 bg-white/10')}
    >
      <span className={cn('absolute top-0.5 h-[18px] w-[18px] rounded-full transition-all', checked ? 'left-[22px] bg-black' : 'left-0.5 bg-white/80')} />
    </button>
  )
}

function Primary({ label, onClick, disabled, busy }: { label: string; onClick: () => void; disabled?: boolean; busy?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={busy || disabled} className={CARD_PRIMARY}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
      {label}
      {busy ? null : <ArrowRight className="h-4 w-4" />}
    </button>
  )
}

export function NewAssistantWizard({
  open,
  initialService,
  businessName,
  websiteUrl,
  onClose,
  onCreated,
}: {
  open: boolean
  initialService: SlotService | null
  businessName: string
  /** The connected website: a Tour assistant builds the tour from one of its pages. */
  websiteUrl: string | null
  onClose: () => void
  onCreated: (id: string) => void
}) {
  const [step, setStep] = useState<Step>(initialService ? 'name' : 'service')
  const [reached, setReached] = useState(initialService ? 1 : 0)
  const [service, setService] = useState<SlotService | null>(initialService)
  const [name, setName] = useState(initialService ? defaultName(businessName, initialService) : '')
  const [nameTouched, setNameTouched] = useState(false)
  const [tone, setTone] = useState<string>('friendly')
  const [language, setLanguage] = useState<AssistantLanguage>('both')
  const [goals, setGoals] = useState<AssistantGoal[]>(['answer'])
  const [note, setNote] = useState('')
  const [useNow, setUseNow] = useState(true)
  const [pageLink, setPageLink] = useState(websiteUrl ? `${websiteUrl.replace(/\/$/u, '')}/` : '')
  const [buildingTour, setBuildingTour] = useState(false)
  const [whatsapp, setWhatsapp] = useState<WhatsAppBehaviour>(DEFAULT_WHATSAPP_BEHAVIOUR)
  const [optionDraft, setOptionDraft] = useState('')
  const [customRequests, setCustomRequests] = useState('')
  const [creating, startCreating] = useTransition()
  const buildsTour = service === 'tour' && Boolean(websiteUrl) && Boolean(pageLink.trim())

  const steps = stepsFor(service)
  const at = steps.indexOf(step)
  const go = (next: Step, list: Step[] = steps) => {
    setStep(next)
    setReached((current) => Math.max(current, list.indexOf(next)))
  }
  const next = () => go(steps[Math.min(at + 1, steps.length - 1)]!)
  const back = () => go(steps[Math.max(at - 1, 0)]!)

  const pickService = (picked: SlotService) => {
    setService(picked)
    if (!nameTouched) setName(defaultName(businessName, picked))
    go('name', stepsFor(picked))
  }

  const patchWhatsapp = (patch: Partial<WhatsAppBehaviour>) => setWhatsapp((current) => ({ ...current, ...patch }))
  const addOption = () => {
    const clean = optionDraft.replace(/\s+/g, ' ').trim().slice(0, OPENING_OPTION_CHARS)
    if (!clean || whatsapp.openingOptions.length >= OPENING_OPTION_MAX || whatsapp.openingOptions.includes(clean)) return
    patchWhatsapp({ openingOptions: [...whatsapp.openingOptions, clean] })
    setOptionDraft('')
  }
  const toggleHandOff = (reason: HandOffReason) =>
    patchWhatsapp({ handOff: whatsapp.handOff.includes(reason) ? whatsapp.handOff.filter((item) => item !== reason) : [...whatsapp.handOff, reason] })
  /** Skip: this card's defaults stay (change them on the canvas later). */
  const skip = (reset: () => void) => {
    reset()
    next()
  }

  const toggleGoal = (goal: AssistantGoal) =>
    setGoals((current) => (current.includes(goal) ? current.filter((item) => item !== goal) : [...current, goal]))

  const create = () => {
    if (!service) return
    startCreating(
      guardAction(async () => {
        const result = await createAssistantFromSteps({
          service,
          name: name.trim(),
          tone,
          language,
          goals,
          note,
          useNow,
          ...(service === 'whatsapp' ? { whatsapp, customRequests } : {}),
        })
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        toast.success(result.linked ? `${name.trim()} now runs ${ASSISTANT_SERVICE_META[service].label}` : `${name.trim()} created`)
        // A Tour assistant starts by reading its first page and writing what it says there.
        if (service === 'tour' && buildsTour) {
          if (!result.linked) {
            toast.info('Your Tour runs on another assistant, so this one built no pages. Use it for Tour, then add pages.')
          } else {
            setBuildingTour(true)
            const built = await buildTourPageFromLink({ link: pageLink, replace: true }).finally(() => setBuildingTour(false))
            if (built.ok) toast.success(`${pageLabel(built.pagePath)}: ${built.sections} sections ready`, built.note ? { description: built.note } : undefined)
            else toast.error(built.error, { description: 'Add the page again from the Tour assistant.' })
          }
        }
        onCreated(result.id)
      }),
    )
  }

  const meta = service ? ASSISTANT_SERVICE_META[service] : null
  const toneLabel = TONES.find((item) => item.id === tone)?.label ?? 'Friendly'
  const languageLabel = ASSISTANT_LANGUAGES.find((item) => item.id === language)?.label ?? 'Both'

  let body: ReactNode
  let footer: ReactNode
  if (step === 'service') {
    body = (
      <div className="grid gap-2">
        {CREATABLE_SERVICES.map((id) => {
          const Icon = ICONS[id]
          return (
            <button key={id} type="button" aria-pressed={service === id} onClick={() => pickService(id)} className={CARD_OPTION}>
              <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{ASSISTANT_SERVICE_META[id].label}</span>
                <span className="block text-xs opacity-70">{ASSISTANT_SERVICE_META[id].description}</span>
              </span>
            </button>
          )
        })}
      </div>
    )
    footer = (
      <>
        <button type="button" onClick={onClose} className={CARD_GHOST}>
          Cancel
        </button>
        <Primary label="Next" disabled={!service} onClick={next} />
      </>
    )
  } else if (step === 'name') {
    body = (
      <div className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>Name</span>
          <input
            value={name}
            maxLength={80}
            autoFocus
            onChange={(event) => {
              setName(event.target.value)
              setNameTouched(true)
            }}
            placeholder="e.g. Maya from Meridian"
            className={CARD_INPUT}
          />
        </label>
        <div className="flex flex-col gap-1.5">
          <span className={LABEL}>Tone</span>
          <div className="flex flex-wrap gap-2">
            {TONES.map((item) => (
              <button key={item.id} type="button" title={item.hint} aria-pressed={tone === item.id} onClick={() => setTone(item.id)} className={CARD_CHIP}>
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className={LABEL}>Language</span>
          <div className="flex flex-wrap gap-2">
            {ASSISTANT_LANGUAGES.map((item) => (
              <button key={item.id} type="button" title={item.hint} aria-pressed={language === item.id} onClick={() => setLanguage(item.id)} className={CARD_CHIP}>
                {item.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-white/60">{ASSISTANT_LANGUAGES.find((item) => item.id === language)?.hint}</span>
        </div>
      </div>
    )
    footer = (
      <>
        <button type="button" onClick={back} className={CARD_GHOST}>
          Back
        </button>
        <Primary label="Next" disabled={!name.trim()} onClick={next} />
      </>
    )
  } else if (step === 'jobs') {
    body = (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          {ASSISTANT_GOALS.map((goal) => (
            <button key={goal.id} type="button" aria-pressed={goals.includes(goal.id)} onClick={() => toggleGoal(goal.id)} className={CARD_CHIP}>
              {goal.label}
            </button>
          ))}
        </div>
        {service === 'tour' ? (
          <label className="flex flex-col gap-1.5">
            <span className={LABEL}>Your website page</span>
            <input
              value={pageLink}
              maxLength={500}
              disabled={!websiteUrl}
              onChange={(event) => setPageLink(event.target.value)}
              placeholder="https://yoursite.com/"
              className={CARD_INPUT}
            />
            <span className="text-xs text-white/60">
              {websiteUrl
                ? 'It reads every section tagged data-sts-step on this page and writes what it says at each one. Add more pages later.'
                : 'Connect your website first (Services → Connection). You can add pages later.'}
            </span>
          </label>
        ) : null}
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>Anything else? (optional)</span>
          <textarea
            value={note}
            maxLength={500}
            onChange={(event) => setNote(event.target.value)}
            placeholder="e.g. Always mention the free first lesson."
            className={CARD_TEXTAREA}
          />
        </label>
      </div>
    )
    footer = (
      <>
        <button type="button" onClick={back} className={CARD_GHOST}>
          Back
        </button>
        <Primary label="Next" disabled={goals.length === 0} onClick={next} />
      </>
    )
  } else if (step === 'opening') {
    body = (
      <div className="flex flex-col gap-3">
        <span className={LABEL}>Options to offer ({whatsapp.openingOptions.length}/{OPENING_OPTION_MAX})</span>
        {whatsapp.openingOptions.length ? (
          <ol className="flex flex-col gap-1.5">
            {whatsapp.openingOptions.map((option, index) => (
              <li key={option} className="flex items-center gap-2 rounded-xl border border-white/20 px-3.5 py-2 text-sm">
                <span className="font-mono text-xs text-white/60">{index + 1}.</span>
                <span className="min-w-0 flex-1 truncate">{option}</span>
                <button
                  type="button"
                  aria-label={`Remove ${option}`}
                  onClick={() => patchWhatsapp({ openingOptions: whatsapp.openingOptions.filter((item) => item !== option) })}
                  className="text-white/60 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ol>
        ) : null}
        {whatsapp.openingOptions.length < OPENING_OPTION_MAX ? (
          <div className="flex gap-2">
            <input
              value={optionDraft}
              maxLength={OPENING_OPTION_CHARS}
              autoFocus
              onChange={(event) => setOptionDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  addOption()
                }
              }}
              placeholder={whatsapp.openingOptions.length ? 'Another option' : 'e.g. See prices'}
              className={CARD_INPUT}
            />
            <button type="button" onClick={addOption} disabled={!optionDraft.trim()} className={CARD_CHIP}>
              Add
            </button>
          </div>
        ) : null}
        <span className="text-xs text-white/60">
          {whatsapp.openingOptions.length
            ? 'They can reply with a number or just type.'
            : 'Leave it empty and the AI picks 3 from what you sell, plus “Something else”.'}
        </span>
      </div>
    )
    footer = (
      <>
        <button type="button" onClick={back} className={CARD_GHOST}>
          Back
        </button>
        <button type="button" onClick={() => skip(() => patchWhatsapp({ openingOptions: [] }))} className={CARD_GHOST}>
          Skip
        </button>
        <Primary label="Next" onClick={next} />
      </>
    )
  } else if (step === 'sales') {
    body = (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <span className={LABEL}>Talk about sales?</span>
          <div className="grid gap-2">
            {SALES_MODES.map((mode) => (
              <button key={mode.id} type="button" aria-pressed={whatsapp.sales === mode.id} onClick={() => patchWhatsapp({ sales: mode.id })} className={CARD_OPTION}>
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{mode.label}</span>
                  <span className="block text-xs opacity-70">{mode.hint}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-white/15 px-3.5 py-3">
          <span className="text-sm">
            Ask for their company or email
            <span className="block text-xs text-white/60">Once, after helping. Research waits for your approval on Lead → Automation.</span>
          </span>
          <CardToggle checked={whatsapp.askDetails} onChange={(askDetails) => patchWhatsapp({ askDetails })} label="Ask for their company or email" />
        </div>
      </div>
    )
    footer = (
      <>
        <button type="button" onClick={back} className={CARD_GHOST}>
          Back
        </button>
        <button
          type="button"
          onClick={() => skip(() => patchWhatsapp({ sales: DEFAULT_WHATSAPP_BEHAVIOUR.sales, askDetails: DEFAULT_WHATSAPP_BEHAVIOUR.askDetails }))}
          className={CARD_GHOST}
        >
          Skip
        </button>
        <Primary label="Next" onClick={next} />
      </>
    )
  } else if (step === 'handoff') {
    body = (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          {HAND_OFF_REASONS.map((reason) => (
            <button key={reason.id} type="button" aria-pressed={whatsapp.handOff.includes(reason.id)} onClick={() => toggleHandOff(reason.id)} className={CARD_CHIP}>
              {reason.label}
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>Custom requests: what should it collect? (optional)</span>
          <textarea
            value={customRequests}
            maxLength={2000}
            onChange={(event) => setCustomRequests(event.target.value)}
            placeholder={'e.g. What they need, size or quantity, deadline, budget, a reference link'}
            className={CARD_TEXTAREA}
          />
          <span className="text-xs text-white/60">Goes in its prompt under Custom requests. Your agent can fill it later with npx @sts-ai/cli init --whatsapp.</span>
        </label>
      </div>
    )
    footer = (
      <>
        <button type="button" onClick={back} className={CARD_GHOST}>
          Back
        </button>
        <button
          type="button"
          onClick={() =>
            skip(() => {
              patchWhatsapp({ handOff: DEFAULT_WHATSAPP_BEHAVIOUR.handOff })
              setCustomRequests('')
            })
          }
          className={CARD_GHOST}
        >
          Skip
        </button>
        <Primary label="Next" onClick={next} />
      </>
    )
  } else {
    const rows: [string, string][] = [
      ['Service', meta?.label ?? '—'],
      ['Name', name.trim()],
      ['Tone', toneLabel],
      ['Language', languageLabel],
      ['Jobs', ASSISTANT_GOALS.filter((goal) => goals.includes(goal.id)).map((goal) => goal.label).join(', ')],
      ...(service === 'tour' ? ([['First page', buildsTour ? pageLink.trim() : 'Add later']] as [string, string][]) : []),
      ...(service === 'whatsapp'
        ? ([
            ['First reply', whatsapp.openingOptions.length ? whatsapp.openingOptions.join(' · ') : 'AI picks 3'],
            ['Sales', SALES_MODES.find((mode) => mode.id === whatsapp.sales)?.label ?? ''],
            ['Leads', whatsapp.askDetails ? 'Asks company or email' : 'Saves the number'],
            ['Hand to me', whatsapp.handOff.length ? `${whatsapp.handOff.length} moments` : 'Never'],
            ['Custom requests', customRequests.trim() ? 'In the prompt' : 'Add later'],
          ] as [string, string][])
        : []),
    ]
    body = (
      <div className="flex flex-col gap-3">
        <dl className="divide-y divide-white/10 rounded-xl border border-white/15 bg-black/15 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-baseline justify-between gap-4 px-3.5 py-2.5">
              <dt className="shrink-0 text-white/60">{label}</dt>
              <dd className="min-w-0 truncate text-right">{value}</dd>
            </div>
          ))}
        </dl>
        {meta ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-white/15 px-3.5 py-3">
            <span className="text-sm">
              Use it for {meta.label} now
              <span className="block text-xs text-white/60">{useNow ? 'It replaces the one running it today.' : 'Only if nothing runs it yet.'}</span>
            </span>
            <CardToggle checked={useNow} onChange={setUseNow} label={`Use it for ${meta.label} now`} />
          </div>
        ) : null}
        {buildingTour ? (
          <p className="text-xs text-white/70" aria-live="polite">
            {BUILDING_LINE}
          </p>
        ) : null}
      </div>
    )
    footer = (
      <>
        <button type="button" onClick={back} className={CARD_GHOST} disabled={creating}>
          Back
        </button>
        <Primary label="Create assistant" busy={creating} disabled={!service || !name.trim()} onClick={create} />
      </>
    )
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next || creating ? null : onClose())}>
      <DialogContent isHideCloseButton className="max-h-[92vh] gap-0 overflow-y-auto border-0 bg-transparent p-0 shadow-none sm:max-w-[460px]">
        <DialogTitle className="sr-only">New assistant</DialogTitle>
        <DialogDescription className="sr-only">Steps: service, name and voice, what it does, then create.</DialogDescription>
        <StepCard
          palette={PALETTES[at % PALETTES.length]}
          title={TITLES[step]}
          step={at + 1}
          total={steps.length}
          line={LINES[step]}
          footer={footer}
          className="min-h-[480px] max-w-none"
          badge={
            <span className="flex items-center gap-3">
              <ol className="flex items-center gap-1.5" aria-label="Steps">
                {steps.map((id, index) => (
                  <li key={id}>
                    <button
                      type="button"
                      disabled={index > reached || creating}
                      onClick={() => go(id)}
                      aria-label={`Step ${index + 1}: ${TITLES[id].join(' ')}`}
                      aria-current={id === step ? 'step' : undefined}
                      className={cn('block h-2 rounded-full transition-all disabled:opacity-30', id === step ? 'w-5 bg-white' : 'w-2 bg-white/50 hover:bg-white/80')}
                    />
                  </li>
                ))}
              </ol>
              <button type="button" onClick={onClose} disabled={creating} aria-label="Close" className="text-white/70 transition-colors hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </span>
          }
        >
          {body}
        </StepCard>
      </DialogContent>
    </Dialog>
  )
}
