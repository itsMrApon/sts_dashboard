'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { resetCallGuideSettings, saveCallGuideSettings } from '@/actions/callGuide'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { guardAction } from '@/lib/clientActionErrors'
import {
  ANCHOR_LABELS,
  GUIDE_KINDS,
  GUIDE_LIMITS,
  GUIDE_PERS,
  calculatorProblem,
  type AnchorId,
  type CallGuideCalculator,
  type CallGuideSettings,
  type GuideQuestion,
} from '@/lib/leads/callGuide/guide'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'

const SELECT = 'h-9 border border-border bg-background px-2 text-sm'
const ANCHORS: AnchorId[] = ['conservative', 'realistic', 'optimistic']

/** "10, 25, 50" → [10, 25, 50]; Bangla digits count. */
function parseList(value: string): number[] {
  return value
    .replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6))
    .split(/[,\s]+/)
    .map((item) => Number(item))
    .filter((item) => Number.isFinite(item) && item > 0)
}

const blankQuestion = (): GuideQuestion => ({
  id: `q${Date.now().toString(36)}`,
  bridge: '',
  ask: '',
  label: '',
  kind: 'count',
  per: 'week',
  pills: [],
  defaultValue: null,
})

/**
 * Lead → Automation → Call guide: the calculators the lead page walks you through on a call.
 * Questions, bridge lines and estimates are the creator's own; the maths stays the same (every
 * answer multiplied), so no formula can be written wrong. A version for a business type replaces
 * the general one on leads of that type.
 */
export function CallGuideEditor({ initial }: { initial: CallGuideSettings }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [guide, setGuide] = useState(initial)
  const [dirty, setDirty] = useState(false)
  // Bumped after a save or reset so the comma-list inputs show the cleaned values.
  const [revision, setRevision] = useState(0)

  const change = (next: CallGuideSettings) => {
    setGuide(next)
    setDirty(true)
  }
  const changeCalculator = (index: number, patch: Partial<CallGuideCalculator>) =>
    change({ ...guide, calculators: guide.calculators.map((item, at) => (at === index ? { ...item, ...patch } : item)) })
  const changeQuestion = (index: number, questionIndex: number, patch: Partial<GuideQuestion>) =>
    changeCalculator(index, {
      questions: guide.calculators[index].questions.map((item, at) => (at === questionIndex ? { ...item, ...patch } : item)),
    })
  const moveQuestion = (index: number, questionIndex: number, by: -1 | 1) => {
    const questions = [...guide.calculators[index].questions]
    const target = questionIndex + by
    if (target < 0 || target >= questions.length) return
    ;[questions[questionIndex], questions[target]] = [questions[target], questions[questionIndex]]
    changeCalculator(index, { questions })
  }

  const makeVersion = (index: number) => {
    if (guide.calculators.length >= GUIDE_LIMITS.calculators) {
      toast.error(`Up to ${GUIDE_LIMITS.calculators} calculators`)
      return
    }
    const source = guide.calculators[index]
    const copy: CallGuideCalculator = {
      ...source,
      id: `${source.id}-v${Date.now().toString(36)}`,
      businessTypes: [],
      questions: source.questions.map((question) => ({ ...question, pills: [...question.pills] })),
    }
    const calculators = [...guide.calculators]
    calculators.splice(index + 1, 0, copy)
    change({ ...guide, calculators })
    toast.info('Version added below', { description: 'Give it the business types it is for, then change its questions.' })
  }

  const save = () =>
    startTransition(
      guardAction(async () => {
        const result = await saveCallGuideSettings(guide)
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        if (result.settings) setGuide(result.settings)
        setDirty(false)
        setRevision((value) => value + 1)
        toast.success('Call guide saved', { description: 'Lead pages use it now.' })
        router.refresh()
      }),
    )

  const reset = () => {
    if (!window.confirm('Go back to the four built-in calculators? Your questions and versions are removed.')) return
    startTransition(
      guardAction(async () => {
        const result = await resetCallGuideSettings()
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        toast.success('Back to the built-in call guide')
        setDirty(false)
        router.refresh()
      }),
    )
  }

  return (
    <section id="call-guide" className="scroll-mt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold">Call guide</h2>
        <span className="font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
          {guide.calculators.filter((item) => item.enabled).length} on
        </span>
      </div>
      <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
        What a lead in Messages walks you through on a call. Every answer is multiplied — how many × percent × hours × money — into a
        month, then the share below is what you tell them they can win back.
      </p>

      <div className="mt-3 flex flex-col gap-4 border border-border p-4">
        <div className="flex flex-wrap items-end gap-4">
          {ANCHORS.map((id) => (
            <label key={id} className="flex flex-col gap-1">
              <span className="text-xs font-medium">{ANCHOR_LABELS[id]}</span>
              <span className="flex items-center gap-1">
                <Input
                  type="number"
                  min={1}
                  max={100}
                  value={guide.anchors[id]}
                  onChange={(event) => change({ ...guide, anchors: { ...guide.anchors, [id]: Number(event.target.value) } })}
                  className="h-9 w-20"
                />
                <span className="text-sm text-muted-foreground">%</span>
              </span>
            </label>
          ))}
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium">Days open a week</span>
            <Input
              type="number"
              min={1}
              max={7}
              value={guide.daysOpenPerWeek}
              onChange={(event) => change({ ...guide, daysOpenPerWeek: Number(event.target.value) })}
              className="h-9 w-20"
            />
          </label>
          <p className="max-w-xs text-xs text-muted-foreground">Turns &ldquo;calls a day&rdquo; into a month.</p>
        </div>

        <div className="flex flex-col gap-2">
          {guide.calculators.map((calculator, index) => {
            const problem = calculator.enabled ? calculatorProblem(calculator) : null
            return (
              <details key={calculator.id} className="border border-border">
                <summary className="flex cursor-pointer flex-wrap items-center gap-3 px-3 py-2">
                  <span className="text-sm font-medium">{calculator.title || 'Untitled'}</span>
                  <span className="text-xs text-muted-foreground">
                    {calculator.questions.length} questions
                    {calculator.businessTypes.length ? ` · for ${calculator.businessTypes.join(', ')}` : ' · any business'}
                  </span>
                  {problem ? <span className="text-xs text-amber-400">{problem}</span> : null}
                  <span className="ml-auto flex items-center gap-2 text-xs" onClick={(event) => event.stopPropagation()}>
                    {calculator.enabled ? 'On' : 'Off'}
                    <Switch
                      checked={calculator.enabled}
                      onCheckedChange={(checked) => changeCalculator(index, { enabled: checked })}
                      aria-label={`${calculator.title} on`}
                    />
                  </span>
                </summary>

                <div className="flex flex-col gap-3 border-t border-border px-3 py-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-medium">Title</span>
                      <Input value={calculator.title} maxLength={80} onChange={(event) => changeCalculator(index, { title: event.target.value })} />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-medium">For business types (empty = any)</span>
                      <Input
                        key={`types:${calculator.id}:${revision}`}
                        defaultValue={calculator.businessTypes.join(', ')}
                        placeholder="salon, spa"
                        onBlur={(event) =>
                          changeCalculator(index, {
                            businessTypes: [
                              ...new Set(
                                event.target.value
                                  .split(',')
                                  .map((type) => type.trim().toLowerCase())
                                  .filter(Boolean),
                              ),
                            ].slice(0, GUIDE_LIMITS.businessTypes),
                          })
                        }
                      />
                    </label>
                    <label className="flex flex-col gap-1 sm:col-span-2">
                      <span className="text-xs font-medium">The problem, in one line</span>
                      <Input
                        value={calculator.problem}
                        maxLength={GUIDE_LIMITS.text}
                        onChange={(event) => changeCalculator(index, { problem: event.target.value })}
                      />
                    </label>
                    <label className="flex flex-col gap-1 sm:col-span-2">
                      <span className="text-xs font-medium">
                        What to read out — two sentences. Use {'{recovered}'} {'{percent}'} {'{yearly}'} {'{lost}'} {'{unit}'} {'{business}'}
                      </span>
                      <Textarea
                        rows={2}
                        value={calculator.script}
                        maxLength={GUIDE_LIMITS.script}
                        onChange={(event) => changeCalculator(index, { script: event.target.value })}
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-medium">The answers add up to (for {'{unit}'})</span>
                      <Input value={calculator.unit} maxLength={30} onChange={(event) => changeCalculator(index, { unit: event.target.value })} />
                    </label>
                  </div>

                  <ol className="flex flex-col gap-2">
                    {calculator.questions.map((question, questionIndex) => (
                      <li key={question.id} className="flex flex-col gap-2 border border-border/70 bg-muted/10 p-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[10px] text-muted-foreground">{questionIndex + 1}</span>
                          <Input
                            value={question.bridge}
                            maxLength={GUIDE_LIMITS.text}
                            placeholder="Bridge line, said first: “Got it — that brings me to…”"
                            onChange={(event) => changeQuestion(index, questionIndex, { bridge: event.target.value })}
                            className="h-8 text-xs italic"
                          />
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 shrink-0"
                            aria-label="Move up"
                            disabled={questionIndex === 0}
                            onClick={() => moveQuestion(index, questionIndex, -1)}
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 shrink-0"
                            aria-label="Move down"
                            disabled={questionIndex === calculator.questions.length - 1}
                            onClick={() => moveQuestion(index, questionIndex, 1)}
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 shrink-0"
                            aria-label="Remove question"
                            onClick={() =>
                              changeCalculator(index, { questions: calculator.questions.filter((_, at) => at !== questionIndex) })
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                        <Input
                          value={question.ask}
                          maxLength={GUIDE_LIMITS.text}
                          placeholder="The question you ask"
                          onChange={(event) => changeQuestion(index, questionIndex, { ask: event.target.value })}
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={question.kind}
                            aria-label="Answer is"
                            onChange={(event) => changeQuestion(index, questionIndex, { kind: event.target.value as GuideQuestion['kind'] })}
                            className={SELECT}
                          >
                            {GUIDE_KINDS.map((kind) => (
                              <option key={kind.id} value={kind.id}>
                                {kind.label}
                              </option>
                            ))}
                          </select>
                          {question.kind === 'count' ? (
                            <select
                              value={question.per}
                              aria-label="Answered per"
                              onChange={(event) => changeQuestion(index, questionIndex, { per: event.target.value as GuideQuestion['per'] })}
                              className={SELECT}
                            >
                              {GUIDE_PERS.map((per) => (
                                <option key={per.id} value={per.id}>
                                  {per.label}
                                </option>
                              ))}
                            </select>
                          ) : null}
                          <Input
                            value={question.label}
                            maxLength={60}
                            placeholder="Short name: calls"
                            aria-label="Short name"
                            onChange={(event) => changeQuestion(index, questionIndex, { label: event.target.value })}
                            className="h-9 w-40"
                          />
                          <Input
                            key={`pills:${question.id}:${revision}`}
                            defaultValue={question.pills.join(', ')}
                            placeholder={question.kind === 'money' ? 'Estimates in USD: 25, 50, 100' : 'Estimates: 10, 25, 50'}
                            aria-label="One-tap estimates"
                            onBlur={(event) =>
                              changeQuestion(index, questionIndex, { pills: parseList(event.target.value).slice(0, GUIDE_LIMITS.pills) })
                            }
                            className="h-9 w-48"
                          />
                          <Input
                            type="number"
                            value={question.defaultValue ?? ''}
                            placeholder="Pre-filled"
                            aria-label="Pre-filled answer"
                            onChange={(event) =>
                              changeQuestion(index, questionIndex, {
                                defaultValue: event.target.value === '' ? null : Number(event.target.value),
                              })
                            }
                            className="h-9 w-28"
                          />
                        </div>
                      </li>
                    ))}
                  </ol>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={calculator.questions.length >= GUIDE_LIMITS.questions}
                      onClick={() => changeCalculator(index, { questions: [...calculator.questions, blankQuestion()] })}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden />
                      Add a question
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => makeVersion(index)}>
                      Make a version for a business type
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto"
                      disabled={guide.calculators.length <= 1}
                      onClick={() => change({ ...guide, calculators: guide.calculators.filter((_, at) => at !== index) })}
                    >
                      Delete calculator
                    </Button>
                  </div>
                </div>
              </details>
            )
          })}
        </div>

        <div className={cn('flex flex-wrap items-center gap-2', !dirty && 'opacity-90')}>
          <Button size="sm" disabled={pending || !dirty} onClick={save}>
            Save call guide
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={reset}>
            Back to built-in
          </Button>
          {dirty ? <span className="text-xs text-amber-400">Not saved yet</span> : null}
        </div>
      </div>
    </section>
  )
}
