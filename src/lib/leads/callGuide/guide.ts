/**
 * The lead page's call guide: a rep's teleprompter and mental-math shield. Each calculator asks the
 * owner a few numbers they can answer on a call (calls a day, how many go unanswered, what a
 * customer is worth), multiplies them into a monthly figure and turns it into a two-sentence line
 * about what they could get back. Client-safe: the lead page, Lead → Automation and the server
 * all use the same maths.
 *
 * The formula is the same for every calculator, so creators can edit questions freely without
 * writing one: monthly value = every answer multiplied, with a count turned into "per month",
 * a percent into a share, and money or hours as they are.
 */

export type GuideQuestionKind = 'count' | 'percent' | 'hours' | 'money'
export type GuidePer = 'day' | 'week' | 'month'

export type GuideQuestion = {
  id: string
  /** A bridge phrase shown small above the question, so the rep steers instead of surveying. */
  bridge: string
  /** What the rep asks, word for word. */
  ask: string
  /** Short name for the breakdown ("calls a day"). */
  label: string
  kind: GuideQuestionKind
  /** Counts only: the time span the owner answers in. */
  per: GuidePer
  /** One-tap estimates. Money pills are in US dollars and shown roughly converted. */
  pills: number[]
  /** Pre-filled answer (an honest industry guess), or null to ask every time. */
  defaultValue: number | null
}

export type LossCalculator = {
  id: string
  title: string
  /** The problem in one line, saved as their problem when the creator hasn't typed one. */
  problem: string
  enabled: boolean
  /** Business types this version is for ("salon", "clinic"); empty = any business. */
  businessTypes: string[]
  /** What the non-money answers multiply into ("bookings", "hours"). */
  unit: string
  /** Two sentences. Placeholders: {recovered} {percent} {lost} {unit} {yearly} {business}. */
  script: string
}

export type CallGuideCalculator = LossCalculator & { questions: GuideQuestion[] }

export type CallGuideAnchors = { conservative: number; realistic: number; optimistic: number }
export type AnchorId = keyof CallGuideAnchors

export type CallGuideSettings = {
  calculators: CallGuideCalculator[]
  /** The share of the loss they could get back, for the three buttons. */
  anchors: CallGuideAnchors
  /** Turns "calls a day" into a month. */
  daysOpenPerWeek: number
}

/** One calculator worked out with a lead, as saved on the lead (CallIntelLead.askedCalc). */
export type AskedCalc = {
  calculatorId: string
  title: string
  answers: Record<string, number>
  anchor: AnchorId
  percent: number
  currency: string
  /** Per month. */
  lost: number
  unit: string
  lossMonthly: number
  recoveredMonthly: number
  at: string
}

export const GUIDE_LIMITS = {
  calculators: 12,
  questions: 8,
  pills: 6,
  text: 240,
  script: 500,
  businessTypes: 12,
} as const

export const GUIDE_KINDS: { id: GuideQuestionKind; label: string }[] = [
  { id: 'count', label: 'How many' },
  { id: 'percent', label: 'Percent' },
  { id: 'hours', label: 'Hours' },
  { id: 'money', label: 'Money' },
]
export const GUIDE_PERS: { id: GuidePer; label: string }[] = [
  { id: 'day', label: 'a day' },
  { id: 'week', label: 'a week' },
  { id: 'month', label: 'a month' },
]
export const ANCHOR_LABELS: Record<AnchorId, string> = {
  conservative: 'Conservative',
  realistic: 'Realistic',
  optimistic: 'Optimistic',
}

const WEEKS_PER_MONTH = 52 / 12

const q = (question: Omit<GuideQuestion, 'per'> & { per?: GuidePer }): GuideQuestion => ({ per: 'month', ...question })

const VALUE_OF_A_CUSTOMER = q({
  id: 'value',
  bridge: 'And so I picture it right…',
  ask: "What's a typical customer worth to you — one visit or one sale?",
  label: 'a customer is worth',
  kind: 'money',
  pills: [25, 50, 100, 250, 500],
  defaultValue: null,
})

export const DEFAULT_CALL_GUIDE: CallGuideSettings = {
  anchors: { conservative: 30, realistic: 50, optimistic: 75 },
  daysOpenPerWeek: 6,
  calculators: [
    {
      id: 'missed-calls',
      title: 'Missed or unanswered calls',
      problem: "Calls go unanswered after hours or when they're busy, and those callers book somewhere else.",
      enabled: true,
      businessTypes: [],
      unit: 'customers',
      script:
        'Catching just {percent}% of the calls you miss would bring in about {recovered} more every month. That money is already calling you — it just isn’t getting answered.',
      questions: [
        q({
          id: 'calls',
          bridge: 'Let me ask you something quick about your phone.',
          ask: 'On a normal day, how many calls do you get?',
          label: 'calls',
          kind: 'count',
          per: 'day',
          pills: [10, 25, 50, 100],
          defaultValue: null,
        }),
        q({
          id: 'missed',
          bridge: 'And honestly — when it gets busy, or after hours…',
          ask: 'How many of those go unanswered? Roughly, out of every hundred.',
          label: 'go unanswered',
          kind: 'percent',
          pills: [10, 20, 30, 50],
          defaultValue: 20,
        }),
        q({
          id: 'book',
          bridge: 'Got it — that actually brings me to my next question.',
          ask: 'Of the people who call, how many usually end up booking or buying?',
          label: 'would have bought',
          kind: 'percent',
          pills: [20, 30, 50, 70],
          defaultValue: 30,
        }),
        VALUE_OF_A_CUSTOMER,
      ],
    },
    {
      id: 'slow-replies',
      title: 'Slow or no reply to messages',
      problem: 'Messages on WhatsApp, Facebook or the website wait too long, and those people ask someone else.',
      enabled: true,
      businessTypes: [],
      unit: 'customers',
      script:
        'Answering even {percent}% of those late messages in time is worth about {recovered} a month. People who message are ready to buy — they just go to whoever answers first.',
      questions: [
        q({
          id: 'messages',
          bridge: 'Let me ask about your messages for a second.',
          ask: 'In a week, how many messages come in — WhatsApp, Facebook, your website?',
          label: 'messages',
          kind: 'count',
          per: 'week',
          pills: [10, 30, 60, 100],
          defaultValue: null,
        }),
        q({
          id: 'late',
          bridge: 'Quick one on that…',
          ask: 'How many of those wait more than an hour for an answer — or get none?',
          label: 'wait too long',
          kind: 'percent',
          pills: [10, 25, 40, 60],
          defaultValue: 25,
        }),
        q({
          id: 'elsewhere',
          bridge: 'Got it — that actually brings me to my next question.',
          ask: 'When someone waits that long, how many just go to someone else?',
          label: 'go elsewhere',
          kind: 'percent',
          pills: [20, 30, 50],
          defaultValue: 30,
        }),
        VALUE_OF_A_CUSTOMER,
      ],
    },
    {
      id: 'wrong-leads',
      title: 'Wrong or unqualified leads',
      problem: 'Time goes into enquiries that were never going to buy — wrong area, no budget, just browsing.',
      enabled: true,
      businessTypes: [],
      unit: 'hours',
      script:
        'Getting back {percent}% of the time you spend on people who never buy is worth about {recovered} a month. That’s time you could give the customers who do.',
      questions: [
        q({
          id: 'enquiries',
          bridge: 'Let me ask about the people who get in touch.',
          ask: 'In a week, how many enquiries do you get?',
          label: 'enquiries',
          kind: 'count',
          per: 'week',
          pills: [10, 25, 50, 100],
          defaultValue: null,
        }),
        q({
          id: 'wrong',
          bridge: 'And be honest with me…',
          ask: 'How many of those were never going to buy — wrong area, no budget, just looking?',
          label: 'never buy',
          kind: 'percent',
          pills: [20, 30, 50, 70],
          defaultValue: 40,
        }),
        q({
          id: 'hours',
          bridge: 'Got it — that brings me to the next one.',
          ask: 'How much time goes into each one — calls, messages, quotes?',
          label: 'hours each',
          kind: 'hours',
          pills: [0.25, 0.5, 1, 2],
          defaultValue: 0.5,
        }),
        q({
          id: 'hourValue',
          bridge: 'Last one on this…',
          ask: "What's an hour of your time — or your team's — worth to the business?",
          label: 'an hour is worth',
          kind: 'money',
          pills: [15, 25, 50, 100],
          defaultValue: null,
        }),
      ],
    },
    {
      id: 'services-not-shown',
      title: 'Services not shown well',
      problem: "People look at the website or Google listing and leave without asking, because the services and prices aren't clear.",
      enabled: true,
      businessTypes: [],
      unit: 'customers',
      script:
        'If your page showed what you do the way you explain it to me, winning even {percent}% of those extra customers is about {recovered} a month. They’re already looking — they just need a reason to ask.',
      questions: [
        q({
          id: 'visitors',
          bridge: 'Let me ask about your website and Google listing.',
          ask: 'About how many people look at them in a month?',
          label: 'people look',
          kind: 'count',
          per: 'month',
          pills: [100, 300, 1000, 3000],
          defaultValue: null,
        }),
        q({
          id: 'more',
          bridge: 'Picture your page showing your services and prices clearly…',
          ask: 'Out of every hundred people looking, how many more would get in touch?',
          label: 'more would get in touch',
          kind: 'percent',
          pills: [1, 2, 5, 10],
          defaultValue: 2,
        }),
        q({
          id: 'close',
          bridge: 'Got it — that actually brings me to my next question.',
          ask: 'Of the people who get in touch, how many usually buy?',
          label: 'buy',
          kind: 'percent',
          pills: [20, 30, 50],
          defaultValue: 30,
        }),
        VALUE_OF_A_CUSTOMER,
      ],
    },
  ],
}

// ── Reading settings saved as JSON ─────────────────────────────────────────────────────────────

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown, max: number, fallback = '') => (typeof value === 'string' ? value.trim().slice(0, max) : fallback)
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN)
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const slug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)

const isKind = (value: unknown): value is GuideQuestionKind => GUIDE_KINDS.some((kind) => kind.id === value)
const isPer = (value: unknown): value is GuidePer => GUIDE_PERS.some((per) => per.id === value)
export const isAnchorId = (value: unknown): value is AnchorId => typeof value === 'string' && value in ANCHOR_LABELS

/** The most a single answer can be: a percent stops at 100, the rest at something no business has. */
export const answerMax = (kind: GuideQuestionKind) => (kind === 'percent' ? 100 : kind === 'hours' ? 1000 : 10_000_000)

function readQuestion(raw: unknown, index: number, taken: Set<string>): GuideQuestion | null {
  if (!isRecord(raw)) return null
  const ask = text(raw.ask, GUIDE_LIMITS.text)
  if (ask.length < 3) return null
  const kind = isKind(raw.kind) ? raw.kind : 'count'
  let id = slug(text(raw.id, 40)) || `q${index + 1}`
  while (taken.has(id)) id = `${id}-${index + 1}`
  taken.add(id)
  const max = answerMax(kind)
  const pills = Array.isArray(raw.pills)
    ? [...new Set(raw.pills.map(num).filter((value) => Number.isFinite(value) && value > 0 && value <= max))].slice(0, GUIDE_LIMITS.pills)
    : []
  const fallback = num(raw.defaultValue)
  return {
    id,
    bridge: text(raw.bridge, GUIDE_LIMITS.text),
    ask,
    label: text(raw.label, 60) || ask.slice(0, 40),
    kind,
    per: isPer(raw.per) ? raw.per : 'month',
    pills,
    defaultValue: Number.isFinite(fallback) && fallback >= 0 && fallback <= max ? fallback : null,
  }
}

function readCalculator(raw: unknown, index: number, taken: Set<string>): CallGuideCalculator | null {
  if (!isRecord(raw)) return null
  const title = text(raw.title, 80)
  if (title.length < 2) return null
  let id = slug(text(raw.id, 40)) || slug(title) || `calculator-${index + 1}`
  while (taken.has(id)) id = `${id}-${index + 1}`
  taken.add(id)
  const questionIds = new Set<string>()
  const questions = (Array.isArray(raw.questions) ? raw.questions : [])
    .map((question, at) => readQuestion(question, at, questionIds))
    .filter((question): question is GuideQuestion => question !== null)
    .slice(0, GUIDE_LIMITS.questions)
  return {
    id,
    title,
    problem: text(raw.problem, GUIDE_LIMITS.text),
    enabled: raw.enabled !== false,
    businessTypes: Array.isArray(raw.businessTypes)
      ? [...new Set(raw.businessTypes.map((type) => text(type, 40).toLowerCase()).filter(Boolean))].slice(0, GUIDE_LIMITS.businessTypes)
      : [],
    unit: text(raw.unit, 30) || 'customers',
    script: text(raw.script, GUIDE_LIMITS.script),
    questions,
  }
}

/** Saved settings (or nothing) as a guide that always works: bad parts are dropped, gaps filled. */
export function readCallGuide(raw: unknown): CallGuideSettings {
  if (!isRecord(raw)) return DEFAULT_CALL_GUIDE
  const anchorsRaw = isRecord(raw.anchors) ? raw.anchors : {}
  const anchor = (id: AnchorId) => {
    const value = num(anchorsRaw[id])
    return Number.isFinite(value) ? clamp(Math.round(value), 1, 100) : DEFAULT_CALL_GUIDE.anchors[id]
  }
  const ids = new Set<string>()
  const calculators = (Array.isArray(raw.calculators) ? raw.calculators : [])
    .map((calculator, index) => readCalculator(calculator, index, ids))
    .filter((calculator): calculator is CallGuideCalculator => calculator !== null)
    .slice(0, GUIDE_LIMITS.calculators)
  const days = num(raw.daysOpenPerWeek)
  return {
    anchors: { conservative: anchor('conservative'), realistic: anchor('realistic'), optimistic: anchor('optimistic') },
    daysOpenPerWeek: Number.isFinite(days) ? clamp(Math.round(days), 1, 7) : DEFAULT_CALL_GUIDE.daysOpenPerWeek,
    calculators: calculators.length ? calculators : DEFAULT_CALL_GUIDE.calculators,
  }
}

/** Why a calculator can't give a money figure yet, or null when it can. */
export function calculatorProblem(calculator: CallGuideCalculator): string | null {
  if (!calculator.questions.length) return 'Add a question.'
  if (!calculator.questions.some((question) => question.kind === 'money')) return 'Add a money question, like what a customer is worth.'
  if (!calculator.questions.some((question) => question.kind === 'count')) return 'Add a "how many" question, like calls a day.'
  if (calculator.questions.filter((question) => question.kind === 'money').length > 1) return 'Keep one money question: two would multiply money by money.'
  return null
}

// ── The maths ──────────────────────────────────────────────────────────────────────────────────

/** How a count answered "a day" or "a week" becomes a month. */
export function perMonthFactor(per: GuidePer, daysOpenPerWeek: number): number {
  if (per === 'day') return daysOpenPerWeek * WEEKS_PER_MONTH
  if (per === 'week') return WEEKS_PER_MONTH
  return 1
}

/** A friendly figure to say out loud: 18,237 → 18,000; 1,437 → 1,400; 87 → 85. */
export function sayable(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0
  const step = value >= 100_000 ? 5000 : value >= 10_000 ? 1000 : value >= 1000 ? 100 : value >= 100 ? 10 : 5
  return Math.max(step, Math.round(value / step) * step)
}

export type GuideResult = {
  /** Non-money answers multiplied, per month (customers, hours). */
  lost: number
  lossMonthly: number
  recoveredMonthly: number
  percent: number
  /** One line per answer, for the hidden breakdown. */
  steps: string[]
}

/** Every answer multiplied: counts per month, percents as shares, then money. Null until all are in. */
export function computeGuide(
  calculator: CallGuideCalculator,
  answers: Record<string, number | null | undefined>,
  settings: Pick<CallGuideSettings, 'anchors' | 'daysOpenPerWeek'>,
  anchor: AnchorId,
): GuideResult | null {
  if (calculatorProblem(calculator)) return null
  let lost = 1
  let money = 1
  const steps: string[] = []
  for (const question of calculator.questions) {
    const value = answers[question.id]
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > answerMax(question.kind)) return null
    if (question.kind === 'money') {
      money = value
      steps.push(`${question.label}: ${value.toLocaleString('en-US')}`)
    } else if (question.kind === 'percent') {
      lost *= value / 100
      steps.push(`${value}% ${question.label}`)
    } else if (question.kind === 'count') {
      const factor = perMonthFactor(question.per, settings.daysOpenPerWeek)
      lost *= value * factor
      steps.push(
        question.per === 'month'
          ? `${value.toLocaleString('en-US')} ${question.label} a month`
          : `${value.toLocaleString('en-US')} ${question.label} ${question.per === 'day' ? `a day × ${Math.round(factor)} open days` : 'a week × 4.3 weeks'}`,
      )
    } else {
      lost *= value
      steps.push(`${value} ${question.label}`)
    }
  }
  const percent = settings.anchors[anchor]
  const lossMonthly = lost * money
  return { lost, lossMonthly, recoveredMonthly: lossMonthly * (percent / 100), percent, steps }
}

// ── Money ──────────────────────────────────────────────────────────────────────────────────────

/** Rough rates for turning the US-dollar estimate pills into the lead's currency. Only for pills. */
const PILL_RATE: Record<string, number> = { usd: 1, eur: 1, gbp: 1, cad: 1.4, aud: 1.5, aed: 3.7, inr: 85, bdt: 120 }

export function moneyPills(pills: number[], currency: string): number[] {
  const rate = PILL_RATE[currency] ?? 1
  return pills.map((pill) => sayable(pill * rate))
}

export function formatMoney(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase(), maximumFractionDigits: 0 }).format(value)
  } catch {
    return `${Math.round(value).toLocaleString('en-US')} ${currency.toUpperCase()}`
  }
}

/** The teleprompter's two sentences, with their figures rounded to something you can say. */
export function renderScript(
  calculator: CallGuideCalculator,
  result: GuideResult,
  currency: string,
  business: string,
): string {
  const lost = result.lost >= 10 ? sayable(result.lost) : Math.round(result.lost * 10) / 10
  const fill: Record<string, string> = {
    recovered: formatMoney(sayable(result.recoveredMonthly), currency),
    yearly: formatMoney(sayable(result.recoveredMonthly * 12), currency),
    percent: String(result.percent),
    lost: lost.toLocaleString('en-US'),
    unit: calculator.unit,
    business: business || 'your business',
  }
  const script = calculator.script || 'Getting back {percent}% of this is worth about {recovered} a month.'
  return script.replace(/\{(recovered|yearly|percent|lost|unit|business)\}/g, (_, key: string) => fill[key] ?? '')
}

/** Calculators for this lead: on, working, and the ones set for their business type first. */
export function calculatorsForLead(settings: CallGuideSettings, businessText: string): CallGuideCalculator[] {
  const haystack = businessText.toLowerCase()
  const fits = (calculator: CallGuideCalculator) => calculator.businessTypes.some((type) => haystack.includes(type))
  const usable = settings.calculators.filter((calculator) => calculator.enabled && !calculatorProblem(calculator))
  // A version set for their business replaces the general one with the same title.
  const fitted = usable.filter(fits)
  const general = usable.filter((calculator) => !calculator.businessTypes.length && !fitted.some((fit) => fit.title === calculator.title))
  return [...fitted, ...general]
}

/** Saved results on a lead (CallIntelLead.askedCalc), bad rows dropped. */
export function readAskedCalcs(raw: unknown): AskedCalc[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((row) => {
    if (!isRecord(row) || typeof row.calculatorId !== 'string' || typeof row.title !== 'string') return []
    const lossMonthly = num(row.lossMonthly)
    const recoveredMonthly = num(row.recoveredMonthly)
    if (!Number.isFinite(lossMonthly) || !Number.isFinite(recoveredMonthly)) return []
    const answers: Record<string, number> = {}
    if (isRecord(row.answers)) {
      for (const [key, value] of Object.entries(row.answers)) if (typeof value === 'number' && Number.isFinite(value)) answers[key] = value
    }
    return [
      {
        calculatorId: row.calculatorId,
        title: row.title,
        answers,
        anchor: isAnchorId(row.anchor) ? row.anchor : 'realistic',
        percent: Number.isFinite(num(row.percent)) ? num(row.percent) : 0,
        currency: typeof row.currency === 'string' ? row.currency : 'usd',
        lost: Number.isFinite(num(row.lost)) ? num(row.lost) : 0,
        unit: typeof row.unit === 'string' ? row.unit : '',
        lossMonthly,
        recoveredMonthly,
        at: typeof row.at === 'string' ? row.at : new Date(0).toISOString(),
      },
    ]
  })
}
