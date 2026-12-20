'use client'

import { useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { removeLeadCalculation, saveLeadCalculation } from '@/actions/callGuide'
import { PlainControls } from '@/components/sakuga/SakugaScope'
import { cardButton, cardChoice, cardField, cardHint, cardInset, cardLabel } from '@/components/messages/leadCardStyles'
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
 * The Call guide (a card in the lead's chat in Messages): the rep's secret teleprompter and mental-math shield, used while on a call with the lead (they
 * hear, they don't see): one question at a time with a bridge line to say first, one-tap
 * estimates, then two sentences to read out about what they could get back. Saving makes it
 * their number on the lead.
 */
export function LeadCallGuide({ lead, guide, onChanged }: { lead: LeadProfileData; guide: CallGuideSettings; onChanged?: () => void }) {
  const router = useRouter()
  const refresh = onChanged ?? (() => router.refresh())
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
        refresh()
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
        refresh()
      }),
    )

  const currencyPicker = (
    <select
      value={currency}
      aria-label="Their currency"
      onChange={(event) => setCurrency(event.target.value)}
      className={cn(cardField, 'h-7 w-auto py-0 pr-7 pl-2 text-[0.75rem]')}
    >
      {ASKED_CURRENCIES.map((code) => (
        <option key={code} value={code}>
          {code.toUpperCase()}
        </option>
      ))}
    </select>
  )

  return (
    <PlainControls>
      {!calculator ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-start gap-3">
            <p className="flex-1 text-[0.875rem]/[1.25rem] text-(color:--chatcn-fg-muted)">
              On a call, pick what fits them. Ask one question at a time; the guide does the maths and gives you two sentences to read
              out.
            </p>
            {currencyPicker}
          </div>
          {calculators.length ? (
            <div className="grid gap-1.5 sm:grid-cols-2">
              {calculators.map((item) => {
                const done = saved.find((calc) => calc.calculatorId === item.id)
                return (
                  <div key={item.id} className={cn(cardChoice(Boolean(done)), 'flex items-center gap-2 p-0')}>
                    <button type="button" onClick={() => open(item)} className="flex min-w-0 flex-1 flex-col items-start px-3 py-2 text-left">
                      <span className="flex items-center gap-1.5 font-medium text-(color:--chatcn-fg)">
                        {done ? <Check className="size-3.5 text-(color:--chatcn-green)" aria-hidden /> : null}
                        {item.title}
                      </span>
                      <span className={cardHint}>
                        {done
                          ? `${formatMoney(done.recoveredMonthly, done.currency)} a month at ${done.percent}%`
                          : `${item.questions.length} questions${item.businessTypes.length ? ` · for ${item.businessTypes.join(', ')}` : ''}`}
                      </span>
                    </button>
                    {done ? (
                      <button type="button" className={cn(cardButton('ghost'), 'mr-1.5 h-7 px-2.5')} disabled={pending} onClick={() => remove(item.id)}>
                        Remove
                      </button>
                    ) : null}
                  </div>
                )
              })}
              {/* Results from a calculator that's now off, deleted or replaced by a version: still in their number. */}
              {saved
                .filter((calc) => !calculators.some((item) => item.id === calc.calculatorId))
                .map((calc) => (
                  <div key={calc.calculatorId} className={cn(cardChoice(false), 'flex items-center gap-2 border-dashed p-0')}>
                    <span className="flex min-w-0 flex-1 flex-col px-3 py-2">
                      <span className="flex items-center gap-1.5 font-medium text-(color:--chatcn-fg)">
                        <Check className="size-3.5 text-(color:--chatcn-green)" aria-hidden />
                        {calc.title}
                      </span>
                      <span className={cardHint}>
                        {formatMoney(calc.recoveredMonthly, calc.currency)} a month at {calc.percent}% · earlier version
                      </span>
                    </span>
                    <button type="button" className={cn(cardButton('ghost'), 'mr-1.5 h-7 px-2.5')} disabled={pending} onClick={() => remove(calc.calculatorId)}>
                      Remove
                    </button>
                  </div>
                ))}
            </div>
          ) : (
            <p className="text-[0.875rem]/[1.25rem] text-(color:--chatcn-amber)">Every calculator is off. Turn one on in Lead → Automation → Call guide.</p>
          )}
        </div>
      ) : question ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <span className={cardLabel}>
              {calculator.title} · {step + 1} of {questions.length}
            </span>
            <span className="flex flex-1 gap-1" aria-hidden>
              {questions.map((item, index) => (
                <span
                  key={item.id}
                  className={cn(
                    'h-1 w-5 rounded-full',
                    index < step ? 'bg-(color:--chatcn-fg)' : index === step ? 'bg-(color:--chatcn-fg-subtle)' : 'bg-(color:--chatcn-border)',
                  )}
                />
              ))}
            </span>
            {currencyPicker}
          </div>
          {question.bridge ? <p className="text-[0.875rem]/[1.25rem] text-(color:--chatcn-fg-subtle) italic">Say: “{question.bridge}”</p> : null}
          <p className="text-xl leading-snug font-semibold text-balance">{question.ask}</p>
          <form
            className="flex flex-wrap items-center gap-1.5"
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
                className={cn(cardField, 'h-10 w-28 text-lg font-semibold tabular-nums')}
              />
              <span className={cardHint}>{suffix(question, currency)}</span>
            </label>
            {(question.kind === 'money' ? moneyPills(question.pills, currency) : question.pills).map((pill) => (
              <button
                key={pill}
                type="button"
                onClick={() => answer(pill)}
                className={cn(cardChoice(answers[question.id] === pill), 'h-10 min-w-14 text-center font-medium tabular-nums')}
              >
                {pillLabel(question, pill, currency)}
              </button>
            ))}
          </form>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" className={cardButton('ghost')} onClick={() => (step === 0 ? setCalculatorId(null) : goTo(step - 1))}>
              <ChevronLeft aria-hidden />
              {step === 0 ? 'Close' : 'Back'}
            </button>
            <button type="button" className={cardButton('primary')} onClick={next}>
              Next
              <ChevronRight aria-hidden />
            </button>
            <span className={cardHint}>Enter goes to the next one. Tapping an estimate moves on too.</span>
          </div>
        </div>
      ) : result ? (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="How much they could get back">
            {ANCHORS.map((id) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={anchor === id}
                onClick={() => setAnchor(id)}
                className={cn(cardChoice(anchor === id), 'flex flex-col items-center py-2')}
              >
                <span className="font-medium">{ANCHOR_LABELS[id]}</span>
                <span className={cn(cardHint, 'tabular-nums')}>{guide.anchors[id]}%</span>
              </button>
            ))}
          </div>

          {/* The teleprompter: two sentences, big, to read out as they are. */}
          <p
            className="rounded-(--chatcn-radius-md) bg-(color:--chatcn-primary) px-4 py-4 text-xl leading-snug font-semibold text-(color:--chatcn-primary-fg)"
            aria-live="polite"
          >
            {renderScript(calculator, result, currency, lead.company || lead.name)}
          </p>

          <details>
            <summary className={cn(cardHint, 'cursor-pointer')}>How it&apos;s worked out</summary>
            <div className={cn(cardInset, 'mt-2 space-y-1 font-mono text-[0.75rem]/[1.1rem] text-(color:--chatcn-fg-muted)')}>
              <p>{result.steps.join(' × ')}</p>
              <p>
                ≈ {Math.round(result.lost * 10) / 10} {calculator.unit} a month · {formatMoney(Math.round(result.lossMonthly), currency)} a month slips
                away
              </p>
              <p>
                × {result.percent}% = {formatMoney(Math.round(result.recoveredMonthly), currency)} a month to win back (read out as{' '}
                {formatMoney(sayable(result.recoveredMonthly), currency)})
              </p>
            </div>
          </details>

          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={cardButton('primary')} disabled={pending} onClick={save}>
              Save as their number
            </button>
            <button type="button" className={cardButton()} disabled={pending} onClick={() => goTo(0)}>
              Change answers
            </button>
            <button type="button" className={cardButton('ghost')} disabled={pending} onClick={() => setCalculatorId(null)}>
              Close
            </button>
          </div>
        </div>
      ) : (
        <p className="text-[0.875rem]/[1.25rem] text-(color:--chatcn-amber)">
          An answer is missing.{' '}
          <button type="button" className="underline" onClick={() => goTo(0)}>
            Go through the questions again
          </button>
        </p>
      )}
    </PlainControls>
  )
}

/** Their number so far: the card's label in Messages. Null = nothing worked out yet. */
export function callGuideStatus(lead: LeadProfileData): string | null {
  const saved = lead.asked?.calcs ?? []
  if (!saved.length) return null
  const total = saved.reduce((sum, calc) => sum + calc.recoveredMonthly, 0)
  return `${formatMoney(sayable(total), saved[0].currency)} a month to win back`
}
