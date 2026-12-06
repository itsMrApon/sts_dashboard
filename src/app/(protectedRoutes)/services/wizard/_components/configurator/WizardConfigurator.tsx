'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowDown,
  ArrowUp,
  Compass,
  Footprints,
  Play,
  Plus,
  Square,
  Trash2,
  UserRound,
  Waves,
} from 'lucide-react'
import { toast } from '@/lib/toast'
import { TourPageCard } from './TourPageCard'
import { pageLabel } from '@/lib/wizard/tourPages'
import { setVoiceWizardPublished, updateVoiceWizard } from '@/actions/voiceWizard'
import { ServiceStudio } from '@/components/services/studio/ServiceStudio'
import { Field, Segmented, StudioSection, ToggleRow } from '@/components/services/studio/StudioPrimitives'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import {
  WIZARD_LANGUAGES,
  WIZARD_LIMITS,
  WIZARD_PAUSES,
  WIZARD_PLAY_MODES,
  WIZARD_VOICES,
  emptyStep,
  spokenText,
  type VoiceWizardStep,
  type WizardLanguage,
  type WizardSettings,
  type WizardShape,
  type WizardThemeId,
} from '@/lib/wizard/types'
import { guardAction } from '@/lib/clientActionErrors'

type EditableWizard = {
  slug: string
  name: string
  guideName: string
  language: WizardLanguage
  voice: string
  theme: WizardThemeId
  shape: WizardShape
  steps: VoiceWizardStep[]
  settings: WizardSettings
  isPublished: boolean
  /** Set when this is a product's own profile; its AI agent is chosen in the product's settings. */
  product?: { id: string; title: string; agentName: string | null } | null
}

type Props = {
  initialWizard: EditableWizard
  /**
   * full: a product's tour (it plays in the project room). assistant: one page of the website tour,
   * in AI Agents → the Tour assistant (its guide, playback and each section's line).
   */
  part?: 'full' | 'assistant'
  /** assistant part: the Tour assistant's name (header). */
  assistantName?: string
  /** The website page this tour plays on, and the tour spots your site reported there. */
  page?: { pagePath: string; sections: string[] }
  /** Where to go once this page is removed from the tour. */
  afterRemove?: string
}

const SELECT_CLASS = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm'
const SECTIONS = {
  full: [
    { id: 'basics', label: 'Basics' },
    { id: 'playback', label: 'Playback' },
    { id: 'steps', label: 'Steps' },
  ],
  assistant: [
    { id: 'basics', label: 'Basics' },
    { id: 'playback', label: 'Playback' },
    { id: 'page', label: 'Page' },
    { id: 'steps', label: 'Sections' },
  ],
}

function settingsSnapshot(wizard: EditableWizard) {
  return JSON.stringify({ ...wizard, isPublished: undefined })
}

export function WizardConfigurator({ initialWizard, part = 'full', assistantName, page, afterRemove }: Props) {
  const isWebsite = part === 'assistant'
  const router = useRouter()
  const [wizard, setWizard] = useState<EditableWizard>(initialWizard)
  const [savedSnapshot, setSavedSnapshot] = useState(() => settingsSnapshot(initialWizard))
  const [savedSteps, setSavedSteps] = useState(() => new Map(initialWizard.steps.map((s) => [s.id, spokenText(s)])))
  const [selectedStepId, setSelectedStepId] = useState(initialWizard.steps[0]?.id ?? null)
  const [playingStepId, setPlayingStepId] = useState<string | null>(null)
  const [isSaving, startSaving] = useTransition()
  const [isPublishing, startPublishing] = useTransition()
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const isDirty = settingsSnapshot(wizard) !== savedSnapshot
  const selectedStep = wizard.steps.find((step) => step.id === selectedStepId) ?? wizard.steps[0]

  // "Go to steps" (product settings) links to #tour-steps. The app scrolls inside its own panel,
  // so the browser's hash jump doesn't reach it: bring the section into view ourselves.
  useEffect(() => {
    if (window.location.hash !== '#tour-steps') return
    const frame = window.requestAnimationFrame(() =>
      document.getElementById('studio-steps')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    )
    return () => window.cancelAnimationFrame(frame)
  }, [])

  const patch = useCallback((partial: Partial<EditableWizard>) => {
    setWizard((current) => ({ ...current, ...partial }))
  }, [])

  const patchStep = useCallback((id: string, partial: Partial<VoiceWizardStep>) => {
    setWizard((current) => ({
      ...current,
      steps: current.steps.map((step) => (step.id === id ? { ...step, ...partial } : step)),
    }))
  }, [])

  const moveStep = (index: number, direction: -1 | 1) => {
    setWizard((current) => {
      const target = index + direction
      if (target < 0 || target >= current.steps.length) return current
      const steps = [...current.steps]
      ;[steps[index], steps[target]] = [steps[target], steps[index]]
      return { ...current, steps }
    })
  }

  const removeStep = (id: string) => {
    setWizard((current) => ({ ...current, steps: current.steps.filter((step) => step.id !== id) }))
  }

  const addStep = () => {
    if (wizard.steps.length >= WIZARD_LIMITS.maxSteps) {
      toast.error(`Up to ${WIZARD_LIMITS.maxSteps} steps`)
      return
    }
    const step = emptyStep()
    setWizard((current) => ({ ...current, steps: [...current.steps, step] }))
    setSelectedStepId(step.id)
  }

  const save = () => {
    startSaving(guardAction(async () => {
      const result = await updateVoiceWizard(wizard.slug, {
        name: wizard.name,
        guideName: wizard.guideName,
        language: wizard.language,
        voice: wizard.voice,
        theme: wizard.theme,
        shape: wizard.shape,
        steps: wizard.steps,
        settings: wizard.settings,
      })
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      const next = { ...wizard, steps: result.steps }
      setWizard(next)
      setSavedSnapshot(settingsSnapshot(next))
      setSavedSteps(new Map(result.steps.map((s) => [s.id, spokenText(s)])))
      toast.success(wizard.isPublished ? 'Saved — live page updated' : 'Saved')
      router.refresh()
    }))
  }

  const togglePublished = (published: boolean) => {
    if (isDirty) {
      toast.error('Save your changes first, then publish.')
      return
    }
    startPublishing(guardAction(async () => {
      const result = await setVoiceWizardPublished(wizard.slug, published)
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      patch({ isPublished: published })
      if (published && result.audioKeyMissing) {
        toast.warning('Your tour is live with the browser voice. Add a Cartesia key in AI Agents for the AI voice.', {
          action: { label: 'Open Config', onClick: () => router.push('/ai-agents/config?provider=cartesia') },
        })
      } else if (published && result.audioFailures > 0) {
        toast.warning(`Published, but ${result.audioFailures} clip(s) didn't record, so they'll use the browser voice.`)
      } else {
        toast.success(published ? (isWebsite ? 'This page plays on your site' : 'Tour is live') : isWebsite ? 'This page is off' : 'Tour unpublished')
      }
      router.refresh()
    }))
  }

  const stopPreview = useCallback(() => {
    audioRef.current?.pause()
    if ('speechSynthesis' in window) window.speechSynthesis.cancel()
    setPlayingStepId(null)
  }, [])

  /** Saved English steps play the real Cartesia clip; unsaved/Bangla steps use the browser voice. */
  const previewStep = (step: VoiceWizardStep) => {
    if (playingStepId === step.id) {
      stopPreview()
      return
    }
    stopPreview()
    const text = spokenText(step)
    if (!text) return
    setPlayingStepId(step.id)

    const isSaved = savedSteps.get(step.id) === text && !isDirty
    if (wizard.language === 'en' && isSaved) {
      const audio = audioRef.current ?? new Audio()
      audioRef.current = audio
      audio.src = `/api/wizard/${encodeURIComponent(wizard.slug)}/audio/${encodeURIComponent(step.id)}?v=preview-${Date.now()}`
      audio.onended = () => setPlayingStepId(null)
      audio.onerror = () => {
        setPlayingStepId(null)
        toast.error("Couldn't load the voice clip")
      }
      void audio.play().catch(() => setPlayingStepId(null))
      return
    }

    if (!('speechSynthesis' in window)) {
      setPlayingStepId(null)
      toast.error('This browser has no speech preview')
      return
    }
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = wizard.language === 'bn' ? 'bn-BD' : 'en-US'
    utterance.onend = () => setPlayingStepId(null)
    utterance.onerror = () => setPlayingStepId(null)
    window.speechSynthesis.speak(utterance)
  }

  const voiceLabel = useMemo(
    () => WIZARD_VOICES.find((voice) => voice.id === wizard.voice)?.label ?? wizard.voice,
    [wizard.voice],
  )
  const patchSettings = (partial: Partial<WizardSettings>) => patch({ settings: { ...wizard.settings, ...partial } })
  const pauseLabel = WIZARD_PAUSES.find((pause) => pause.ms === wizard.settings.pauseMs)?.label ?? 'Natural'
  // Website tours that follow the visitor's scrolling have no pace or Next button.
  const followMode = isWebsite && wizard.settings.playMode === 'follow'


  return (
    <ServiceStudio
      name={wizard.product ? 'Product tour' : `${assistantName ?? 'Tour guide'} · ${pageLabel(page?.pagePath ?? '/')}`}
      icon={Compass}
      tagline={isWebsite ? 'Basics and Playback are the same on every page. Each page has its own sections.' : undefined}
      status={{ live: wizard.isPublished, label: wizard.isPublished ? (isWebsite ? 'On your site' : 'Published') : isWebsite ? 'Off' : 'Draft' }}
      toggle={{
        label: isWebsite ? 'On your site' : 'Published',
        checked: wizard.isPublished,
        onChange: togglePublished,
        busy: isPublishing,
        // Product tours play on their share link; website pages play on the website.
        requiresWebsite: isWebsite,
      }}
      dirty={isDirty}
      saving={isSaving}
      onSave={save}
      sections={SECTIONS[part]}
    >
      <StudioSection
        id="basics"
        icon={UserRound}
        title="Basics"
        description="The tour's name, your guide, and the language and voice it narrates in."
        summary={[
          { label: 'guide', value: wizard.guideName || 'Nova' },
          { label: 'language', value: wizard.language === 'bn' ? 'Bangla' : 'English' },
          { label: 'voice', value: wizard.language === 'en' ? voiceLabel : 'browser voice' },
          ...(wizard.product ? [{ label: 'agent', value: wizard.product.agentName ?? 'none yet' }] : []),
        ]}
      >
        {wizard.product ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-muted/20 px-4 py-3 text-sm">
            <div className="min-w-0 space-y-0.5">
              <p className="truncate">
                <span className="text-muted-foreground">Product:</span> {wizard.product.title}
              </p>
              <p>
                <span className="text-muted-foreground">AI agent:</span>{' '}
                {wizard.product.agentName ?? <span className="text-amber-500">none picked yet</span>}
              </p>
            </div>
            <Link
              href={`/projects/${wizard.product.id}`}
              className="shrink-0 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              Change agent in product settings
            </Link>
          </div>
        ) : null}
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Tour name" htmlFor="wizard-name" counter={`${wizard.name.length}/${WIZARD_LIMITS.name}`}>
            <Input id="wizard-name" value={wizard.name} maxLength={WIZARD_LIMITS.name} onChange={(e) => patch({ name: e.target.value })} />
          </Field>
          <Field label="Guide name" htmlFor="guide-name">
            <Input
              id="guide-name"
              value={wizard.guideName}
              maxLength={WIZARD_LIMITS.guideName}
              onChange={(e) => patch({ guideName: e.target.value })}
              placeholder="Nova"
            />
          </Field>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Language">
            <Segmented ariaLabel="Language" value={wizard.language} options={WIZARD_LANGUAGES} onChange={(language) => patch({ language })} />
          </Field>
          <Field label="Voice" htmlFor="wizard-voice">
            {wizard.language === 'en' ? (
              <select id="wizard-voice" className={SELECT_CLASS} value={wizard.voice} onChange={(e) => patch({ voice: e.target.value })}>
                {WIZARD_VOICES.map((voice) => (
                  <option key={voice.id} value={voice.id}>
                    {voice.label}
                  </option>
                ))}
              </select>
            ) : (
              <p className="rounded-md border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
                Bangla narration uses the visitor&apos;s browser voice for now. Captions still advance if their device has no
                Bangla voice.
              </p>
            )}
          </Field>
        </div>
      </StudioSection>

      <StudioSection
        id="playback"
        icon={Waves}
        accent="emerald"
        title="Playback"
        description={isWebsite ? 'How the tour moves through your pages.' : 'How the tour starts, moves between steps and ends.'}
        summary={[
          ...(isWebsite
            ? [{ label: 'plays', value: WIZARD_PLAY_MODES.find((mode) => mode.id === wizard.settings.playMode)?.label ?? 'Visitor scrolls' }]
            : [{ label: 'start', value: wizard.settings.showIntro ? 'intro screen' : 'first step' }]),
          ...(followMode ? [] : [{ label: 'advance', value: wizard.settings.autoAdvance ? `auto · ${pauseLabel}` : 'visitor taps Next' }]),
          ...(isWebsite
            ? []
            : [
                { label: 'progress', value: wizard.settings.showProgress ? 'shown' : 'hidden' },
                { label: 'talk button', value: wizard.settings.showTalkButton ? 'shown' : 'hidden' },
              ]),
        ]}
      >
        {isWebsite ? (
          <Field label="How it plays">
            <Segmented
              ariaLabel="How it plays"
              value={wizard.settings.playMode}
              options={WIZARD_PLAY_MODES}
              onChange={(playMode) => patchSettings({ playMode })}
            />
            <p className="mt-1.5 text-xs text-muted-foreground">
              {followMode
                ? 'The visitor taps Tour and hears the greeting. Each section speaks when they scroll to it.'
                : 'The guide moves the page to each section in turn and speaks it.'}
            </p>
          </Field>
        ) : (
        <ToggleRow
          label="Start with the guide's intro"
          hint="Off opens straight on the first step (the share-link panel always does)."
          checked={wizard.settings.showIntro}
          onChange={(showIntro) => patchSettings({ showIntro })}
        />
        )}
        {followMode ? null : (
        <ToggleRow
          label="Move on automatically"
          hint="Off narrates one step at a time; visitors tap Next to hear the next one."
          checked={wizard.settings.autoAdvance}
          onChange={(autoAdvance) => patchSettings({ autoAdvance })}
        />
        )}
        {wizard.settings.autoAdvance && !followMode ? (
          <Field label="Pace between steps">
            <Segmented
              ariaLabel="Pace between steps"
              value={wizard.settings.pauseMs}
              options={WIZARD_PAUSES.map((pause) => ({ id: pause.ms, label: pause.label }))}
              onChange={(pauseMs) => patchSettings({ pauseMs })}
            />
          </Field>
        ) : null}
        {isWebsite ? null : (
        <>
        <ToggleRow
          label="Show progress"
          hint="The bar of step dots under the captions."
          checked={wizard.settings.showProgress}
          onChange={(showProgress) => patchSettings({ showProgress })}
        />
        <ToggleRow
          label="“Talk to us” at the end"
          hint={wizard.product ? 'Product tours end on Continue to payment instead.' : 'Opens your Chat AI page when it is on.'}
          checked={wizard.settings.showTalkButton}
          onChange={(showTalkButton) => patchSettings({ showTalkButton })}
          disabled={Boolean(wizard.product)}
        />
        </>
        )}
      </StudioSection>

      {page ? <TourPageCard slug={wizard.slug} page={page} afterRemove={afterRemove} /> : null}

      <StudioSection
        id="steps"
        icon={Footprints}
        accent="sky"
        title={isWebsite ? 'Sections' : 'Tour steps'}
        description={
          isWebsite
            ? 'What the guide says when the visitor reaches each section. A line with no section is the greeting: it plays when they start the tour.'
            : 'Each step is a part of the product. The guide speaks the narration, then moves on.'
        }
        summary={[
          { label: isWebsite ? 'lines' : 'steps', value: `${wizard.steps.length} of ${WIZARD_LIMITS.maxSteps}` },
          { label: 'voice', value: wizard.language === 'en' ? 'recorded once, replayed' : 'browser voice' },
        ]}
        action={
          <Button variant="outline" size="sm" onClick={addStep}>
            <Plus className="mr-1.5 h-4 w-4" />
            {isWebsite ? 'Add line' : 'Add step'}
          </Button>
        }
      >
        {page?.sections.length ? (
          <datalist id="tour-page-sections">
            {page.sections.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        ) : null}
        {wizard.steps.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border py-8 text-center text-sm text-muted-foreground">
            {isWebsite ? 'No lines yet. Add one.' : 'No steps yet. Add one.'}
          </p>
        ) : null}

        <ol className="space-y-3">
          {wizard.steps.map((step, index) => (
            <li
              key={step.id}
              onFocusCapture={() => setSelectedStepId(step.id)}
              onClick={() => setSelectedStepId(step.id)}
              className={cn(
                'space-y-3 rounded-xl border p-4 transition-colors',
                selectedStep?.id === step.id ? 'border-primary/60 bg-primary/5' : 'border-border/70 bg-muted/10',
              )}
            >
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full border border-border font-mono text-[10px] text-muted-foreground">
                  {index + 1}
                </span>
                <span className="truncate text-xs font-medium text-muted-foreground">{step.heading || `Step ${index + 1}`}</span>
                <div className="ml-auto flex items-center gap-1">
                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => previewStep(step)} aria-label="Preview voice">
                    {playingStepId === step.id ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  </Button>
                  <Button variant="ghost" size="icon" className="h-7 w-7" disabled={index === 0} onClick={() => moveStep(index, -1)} aria-label="Move up">
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    disabled={index === wizard.steps.length - 1}
                    onClick={() => moveStep(index, 1)}
                    aria-label="Move down"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => removeStep(step.id)} aria-label="Delete step">
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
              <Input
                value={step.heading}
                maxLength={WIZARD_LIMITS.heading}
                onChange={(e) => patchStep(step.id, { heading: e.target.value })}
                placeholder="Section heading"
                aria-label={`Step ${index + 1} heading`}
              />
              <Textarea
                value={step.body}
                maxLength={WIZARD_LIMITS.body}
                onChange={(e) => patchStep(step.id, { body: e.target.value })}
                placeholder="Text shown on the page"
                rows={2}
                aria-label={`Step ${index + 1} text`}
              />
              <div className="space-y-1">
                <Textarea
                  value={step.narration}
                  maxLength={WIZARD_LIMITS.narration}
                  onChange={(e) => patchStep(step.id, { narration: e.target.value })}
                  placeholder="What the guide says (defaults to heading + text)"
                  rows={3}
                  aria-label={`Step ${index + 1} narration`}
                />
                <p className="text-right font-mono text-[10px] text-muted-foreground">
                  {step.narration.length}/{WIZARD_LIMITS.narration}
                </p>
              </div>
              {isWebsite && step.target ? (
                <div className="space-y-1">
                  <label htmlFor={`back-${step.id}`} className="text-xs font-medium">
                    When they come back
                  </label>
                  <Textarea
                    id={`back-${step.id}`}
                    value={step.returnNarration}
                    maxLength={WIZARD_LIMITS.returnNarration}
                    onChange={(e) => patchStep(step.id, { returnNarration: e.target.value })}
                    placeholder="Said if the visitor scrolls back here, e.g. “Back for another look? Fair.” Empty: stays quiet."
                    rows={2}
                  />
                  <p className="text-right font-mono text-[10px] text-muted-foreground">
                    {step.returnNarration.length}/{WIZARD_LIMITS.returnNarration}
                  </p>
                </div>
              ) : null}
              <div className="space-y-1">
                <Input
                  value={step.target}
                  maxLength={WIZARD_LIMITS.target}
                  onChange={(e) => patchStep(step.id, { target: e.target.value })}
                  placeholder={page?.sections.length ? `Section on this page, e.g. ${page.sections[0]}` : 'Website section (optional), e.g. pricing'}
                  aria-label={`Step ${index + 1} website section`}
                  list={page?.sections.length ? 'tour-page-sections' : undefined}
                />
                {page?.sections.length && step.target && !page.sections.includes(step.target) ? (
                  <p className="text-[10px] text-amber-500">Not found on {page.pagePath} yet. Check the name, or add the tag to that page.</p>
                ) : null}
                {step.target ? (
                  <p className="text-[10px] text-muted-foreground">
                    On your site: <code>{`<section data-sts-step="${step.target}">`}</code>
                  </p>
                ) : null}
              </div>
              <div className="grid gap-2 sm:grid-cols-[160px_minmax(0,1fr)]">
                <Input
                  value={step.ctaLabel}
                  maxLength={WIZARD_LIMITS.ctaLabel}
                  onChange={(e) => patchStep(step.id, { ctaLabel: e.target.value })}
                  placeholder="Button label"
                  aria-label={`Step ${index + 1} button label`}
                />
                <Input
                  value={step.ctaUrl}
                  maxLength={WIZARD_LIMITS.ctaUrl}
                  onChange={(e) => patchStep(step.id, { ctaUrl: e.target.value })}
                  placeholder="https://… or /chat/your-room"
                  aria-label={`Step ${index + 1} button link`}
                />
              </div>
            </li>
          ))}
        </ol>
        <p className="text-xs text-muted-foreground">
          Every English line is recorded once (again only when you change it). Visitors replay the stored clips, so tours
          don&apos;t add per-visit voice costs.
        </p>
      </StudioSection>
    </ServiceStudio>
  )
}
