'use client'

import { useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, ChevronLeft, ChevronRight, Headphones } from 'lucide-react'
import { removeLeadCalculation, saveLeadCalculation } from '@/actions/callGuide'
import { PlainControls } from '@/components/sakuga/SakugaScope'
import { Button } from '@/components/ui/button'
import { guardAction } from '@/lib/clientActionErrors'
import { ASKED_CURRENCIES } from '@/lib/leads/asked'
import {
  ANCHOR_LABELS,
  calculatorsForLead,
  computeGuide,
  formatMoney,
  moneyPills,
  renderScript,
  sayable,
  type AnchorId,
  type CallGuideCalculator,
  type CallGuideSettings,
  type GuideQuestion,
} from '@/lib/leads/callGuide/guide'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import type { LeadProfileData } from './leadProfileTypes'

const ANCHORS: AnchorId[] = ['conservative', 'realistic', 'optimistic']

/** A Bangladeshi number most likely talks in taka; everyone else starts in dollars. */
function startCurrency(lead: LeadProfileData) {
  if (lead.asked?.calcs?.length) return lead.asked.calcs[0].currency
  if (lead.asked?.currency) return lead.asked.currency
  return (lead.phone ?? '').replace(/\D/g, '').startsWith('880') ? 'bdt' : 'usd'
}

function startAnswers(calculator: CallGuideCalculator, lead: LeadProfileData): Record<string, number | null> {
  const saved = lead.asked?.calcs?.find((calc) => calc.calculatorId === calculator.id)
  return Object.fromEntries(calculator.questions.map((question) => [question.id, saved?.answers[question.id] ?? question.defaultValue]))
}

function suffix(question: GuideQuestion, currency: string) {
  if (question.kind === 'percent') return '%'
  if (question.kind === 'hours') return 'hours'
  if (question.kind === 'money') return currency.toUpperCase()
  return question.per === 'day' ? 'a day' : question.per === 'week' ? 'a week' : 'a month'
}

function pillLabel(question: GuideQuestion, value: number, currency: string) {
  if (question.kind === 'percent') return `${value}%`
  if (question.kind === 'hours') return value < 1 ? `${Math.round(value * 60)} min` : `${value} h`
  if (question.kind === 'money') return formatMoney(value, currency)
  return value.toLocaleString('en-US')
}

/**
 * The rep's secret teleprompter and mental-math shield, used while on a call with the lead (they
 * hear, they don't see): one question at a time with a bridge line to say first, one-tap
 * estimates, then two sentences to read out about what they could get back. Saving makes it
 * their number on the lead.
 */
export function LeadCallGuide({ lead, guide }: { lead: LeadProfileData; guide: CallGuideSettings }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const business = [lead.maps?.category, lead.company, lead.name].filter(Boolean).join(' ')
  const calculators = useMemo(() => calculatorsForLead(guide, business), [guide, business])
  const saved = lead.asked?.calcs ?? []

  const [calculatorId, setCalculatorId] = useState<string | null>(null)
  const calculator = calculators.find((item) => item.id === calculatorId) ?? null
  const [answers, setAnswers] = useState<Record<string, number | null>>({})
  const [step, setStep] = useState(0)
  const [draft, setDraft] = useState('')
  const [anchor, setAnchor] = useState<AnchorId>('realistic')
  const [currency, setCurrency] = useState(() => startCurrency(lead))
  const inputRef = useRef<HTMLInputElement>(null)

  const questions = calculator?.questions ?? []
  const onResult = calculator !== null && step >= questions.length
  const question = calculator && !onResult ? questions[step] : null
  const result = calculator && onResult ? computeGuide(calculator, answers, guide, anchor) : null

  const focusInput = () => window.setTimeout(() => inputRef.current?.focus(), 0)

  const open = (next: CallGuideCalculator) => {
    const start = startAnswers(next, lead)
    setCalculatorId(next.id)
    setAnswers(start)
    setStep(0)
    setDraft(start[next.questions[0]?.id] != null ? String(start[next.questions[0].id]) : '')
    setAnchor(saved.find((calc) => calc.calculatorId === next.id)?.anchor ?? 'realistic')
    focusInput()
  }

  const goTo = (index: number, nextAnswers = answers) => {
    setStep(index)
    const nextQuestion = questions[index]
    setDraft(nextQuestion && nextAnswers[nextQuestion.id] != null ? String(nextAnswers[nextQuestion.id]) : '')
    if (nextQuestion) focusInput()
  }

  /** Keep the typed or tapped answer and move on. */
  const answer = (value: number) => {
    if (!question) return
    const nextAnswers = { ...answers, [question.id]: value }
    setAnswers(nextAnswers)
    goTo(step + 1, nextAnswers)
  }

  const next = () => {
    const value = Number(draft.replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6)).replace(/[^\d.]/g, ''))
    if (!draft.trim() || !Number.isFinite(value)) {
      toast.error('Type their answer or tap an estimate')
      return
    }
    if (question?.kind === 'percent' && value > 100) {
      toast.error('A percent stops at 100')
      return
    }
    answer(value)
  }

  const save = () => {
    if (!calculator) return
    const clean = Object.fromEntries(Object.entries(answers).filter((entry): entry is [string, number] => typeof entry[1] === 'number'))
    startTransition(
      guardAction(async () => {
        const response = await saveLeadCalculation(lead.id, { calculatorId: calculator.id, answers: clean, anchor, currency })
        if (!response.ok) {
          toast.error(response.error)
          return
        }
        toast.success('Saved as their number')
        setCalculatorId(null)
        router.refresh()
      }),
    )
  }

  const remove = (id: string) =>
    startTransition(
      guardAction(async () => {
        const response = await removeLeadCalculation(lead.id, id)
        if (!response.ok) {
          toast.error(response.error)
          return
        }
        router.refresh()
      }),
    )

  const savedTotal = saved.reduce((sum, calc) => sum + calc.recoveredMonthly, 0)

  return (
    <PlainControls>
      <section className="mx-auto w-full max-w-5xl border border-border" aria-labelledby="lead-call-guide-title">
        <header className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
          <Headphones className={cn('h-4 w-4', saved.length ? 'text-indigo-400' : 'text-muted-foreground')} aria-hidden />
          <h2 id="lead-call-guide-title" className="text-sm font-semibold">
            Call guide
          </h2>
          {saved.length ? (
            <span className="font-mono text-[10px] tracking-[0.14em] text-emerald-400 uppercase">
              {saved.length} worked out · {formatMoney(sayable(savedTotal), saved[0].currency)} a month to win back
            </span>
          ) : null}
          <select
            value={currency}
            aria-label="Their currency"
            onChange={(event) => setCurrency(event.target.value)}
            className="ml-auto h-8 border border-border bg-background px-2 text-sm"
          >
            {ASKED_CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {code.toUpperCase()}
              </option>
            ))}
          </select>
        </header>

        {!calculator ? (
          <div className="flex flex-col gap-3 px-4 py-4">
            <p className="text-sm text-muted-foreground">
              On a call, pick what fits them. Ask one question at a time; the guide does the maths and gives you two sentences to
              read out.
            </p>
            {calculators.length ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {calculators.map((item) => {
                  const done = saved.find((calc) => calc.calculatorId === item.id)
                  return (
                    <div key={item.id} className="flex items-center gap-2 border border-border px-3 py-2">
                      <button
                        type="button"
                        onClick={() => open(item)}
                        className="flex min-w-0 flex-1 flex-col items-start text-left hover:underline"
                      >
                        <span className="flex items-center gap-1.5 text-sm font-medium">
                          {done ? <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden /> : null}
                          {item.title}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {done
                            ? `${formatMoney(done.recoveredMonthly, done.currency)} a month at ${done.percent}%`
                            : `${item.questions.length} questions${item.businessTypes.length ? ` · for ${item.businessTypes.join(', ')}` : ''}`}
                        </span>
                      </button>
                      {done ? (
                        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={pending} onClick={() => remove(item.id)}>
                          Remove
                        </Button>
                      ) : null}
                    </div>
                  )
                })}
                {/* Results from a calculator that's now off, deleted or replaced by a version: still in their number. */}
                {saved
                  .filter((calc) => !calculators.some((item) => item.id === calc.calculatorId))
                  .map((calc) => (
                    <div key={calc.calculatorId} className="flex items-center gap-2 border border-dashed border-border px-3 py-2">
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="flex items-center gap-1.5 text-sm font-medium">
                          <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden />
                          {calc.title}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {formatMoney(calc.recoveredMonthly, calc.currency)} a month at {calc.percent}% · earlier version
                        </span>
                      </span>
                      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={pending} onClick={() => remove(calc.calculatorId)}>
                        Remove
                      </Button>
                    </div>
                  ))}
              </div>
            ) : (
              <p className="text-sm text-amber-400">Every calculator is off. Turn one on in Lead → Automation → Call guide.</p>
            )}
          </div>
        ) : question ? (
          <div className="flex flex-col gap-4 px-4 py-5">
            <div className="flex items-center gap-3">
              <span className="font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
                {calculator.title} · {step + 1} of {questions.length}
              </span>
              <span className="flex gap-1" aria-hidden>
                {questions.map((item, index) => (
                  <span key={item.id} className={cn('h-1.5 w-5', index < step ? 'bg-indigo-400' : index === step ? 'bg-indigo-400/50' : 'bg-muted')} />
                ))}
              </span>
            </div>
            {question.bridge ? <p className="text-sm text-muted-foreground italic">Say: “{question.bridge}”</p> : null}
            <p className="text-2xl leading-snug font-semibold text-balance">{question.ask}</p>
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                next()
              }}
            >
              <label className="flex items-center gap-2">
                <input
                  ref={inputRef}
                  value={draft}
                  inputMode="decimal"
                  aria-label={question.ask}
                  onChange={(event) => setDraft(event.target.value)}
                  className="h-12 w-36 border border-border bg-background px-3 text-2xl font-semibold tabular-nums"
                />
                <span className="text-sm text-muted-foreground">{suffix(question, currency)}</span>
              </label>
              <span className="flex flex-wrap gap-1.5">
                {(question.kind === 'money' ? moneyPills(question.pills, currency) : question.pills).map((pill) => (
                  <button
                    key={pill}
                    type="button"
                    onClick={() => answer(pill)}
                    className={cn(
                      'h-10 min-w-14 border border-border px-3 text-sm font-medium tabular-nums transition-colors hover:border-indigo-400 hover:bg-indigo-400/10',
                      answers[question.id] === pill && 'border-indigo-400 bg-indigo-400/10',
                    )}
                  >
                    {pillLabel(question, pill, currency)}
                  </button>
                ))}
              </span>
            </form>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="ghost" onClick={() => (step === 0 ? setCalculatorId(null) : goTo(step - 1))}>
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
                {step === 0 ? 'Close' : 'Back'}
              </Button>
              <Button size="sm" onClick={next}>
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden />
              </Button>
              <span className="text-xs text-muted-foreground">Enter goes to the next one. Tapping an estimate moves on too.</span>
            </div>
          </div>
        ) : result ? (
          <div className="flex flex-col gap-4 px-4 py-5">
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="How much they could get back">
              {ANCHORS.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={anchor === id}
                  onClick={() => setAnchor(id)}
                  className={cn(
                    'flex flex-col items-center border px-2 py-3 transition-colors',
                    anchor === id ? 'border-indigo-400 bg-indigo-400/15' : 'border-border hover:border-indigo-400/60',
                  )}
                >
                  <span className="text-sm font-semibold">{ANCHOR_LABELS[id]}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">{guide.anchors[id]}%</span>
                </button>
              ))}
            </div>

            {/* The teleprompter: two sentences, big, to read out as they are. */}
            <p className="bg-foreground px-6 py-6 text-2xl leading-snug font-semibold text-background sm:text-3xl" aria-live="polite">
              {renderScript(calculator, result, currency, lead.company || lead.name)}
            </p>

            <details className="text-sm">
              <summary className="cursor-pointer text-xs text-muted-foreground">How it&apos;s worked out</summary>
              <div className="mt-2 space-y-1 border-l border-border pl-3 text-xs text-muted-foreground">
                <p>{result.steps.join(' × ')}</p>
                <p>
                  ≈ {Math.round(result.lost * 10) / 10} {calculator.unit} a month · {formatMoney(Math.round(result.lossMonthly), currency)} a month
                  slips away
                </p>
                <p>
                  × {result.percent}% = {formatMoney(Math.round(result.recoveredMonthly), currency)} a month to win back (read out as{' '}
                  {formatMoney(sayable(result.recoveredMonthly), currency)})
                </p>
              </div>
            </details>

            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={pending} onClick={save}>
                Save as their number
              </Button>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => goTo(0)}>
                Change answers
              </Button>
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => setCalculatorId(null)}>
                Close
              </Button>
            </div>
          </div>
        ) : (
          <div className="px-4 py-4 text-sm text-amber-400">
            An answer is missing.{' '}
            <button type="button" className="underline" onClick={() => goTo(0)}>
              Go through the questions again
            </button>
          </div>
        )}
      </section>
    </PlainControls>
  )
}
