'use server'

import { revalidatePath } from 'next/cache'
import { Prisma } from '@prisma/client'
import { onAuthenticateUser } from '@/actions/auth'
import { prismaClient } from '@/lib/prismaClient'
import { isAskedCurrency } from '@/lib/leads/asked'
import {
  answerMax,
  calculatorProblem,
  computeGuide,
  isAnchorId,
  readAskedCalcs,
  readCallGuide,
  type AskedCalc,
  type CallGuideSettings,
} from '@/lib/leads/callGuide/guide'
import { loadCallGuide } from '@/lib/leads/callGuide/loadCallGuide'

type Result = { ok: true } | { ok: false; error: string }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function ownerId(): Promise<string | null> {
  const auth = await onAuthenticateUser()
  return auth.user?.id ?? null
}

/** Lead → Automation → Call guide: save the calculators, their questions and the three shares. */
export async function saveCallGuideSettings(raw: unknown): Promise<Result & { settings?: CallGuideSettings }> {
  const owner = await ownerId()
  if (!owner) return { ok: false, error: 'Sign in again' }
  const settings = readCallGuide(raw)
  const broken = settings.calculators.find((calculator) => calculator.enabled && calculatorProblem(calculator))
  if (broken) return { ok: false, error: `${broken.title}: ${calculatorProblem(broken)}` }
  const { conservative, realistic, optimistic } = settings.anchors
  if (!(conservative <= realistic && realistic <= optimistic)) {
    return { ok: false, error: 'Keep the shares in order: Conservative ≤ Realistic ≤ Optimistic' }
  }
  const json = settings as unknown as Prisma.InputJsonValue
  await prismaClient.callIntelSettings.upsert({
    where: { userId: owner },
    create: { userId: owner, callGuide: json },
    update: { callGuide: json },
  })
  revalidatePath('/lead', 'layout')
  return { ok: true, settings }
}

/** Back to the built-in calculators. */
export async function resetCallGuideSettings(): Promise<Result> {
  const owner = await ownerId()
  if (!owner) return { ok: false, error: 'Sign in again' }
  await prismaClient.callIntelSettings.updateMany({ where: { userId: owner }, data: { callGuide: Prisma.DbNull } })
  revalidatePath('/lead', 'layout')
  return { ok: true }
}

function asJson(calcs: AskedCalc[]): Prisma.InputJsonValue {
  return calcs as unknown as Prisma.InputJsonValue
}

/** Their number becomes the sum of what was worked out with them, per month, in one currency. */
function askedTotals(calcs: AskedCalc[]) {
  return { askedCost: calcs.length ? Math.round(calcs.reduce((sum, calc) => sum + calc.lossMonthly, 0)) : null }
}

/**
 * The call guide's "Save as their number": the server works the figure out again from the
 * creator's own calculator (the page's maths is not trusted) and keeps one result per calculator.
 */
export async function saveLeadCalculation(
  leadId: string,
  input: { calculatorId: string; answers: Record<string, number>; anchor: string; currency: string },
): Promise<Result> {
  const owner = await ownerId()
  if (!owner) return { ok: false, error: 'Sign in again' }
  if (!UUID_RE.test(leadId) || !input || typeof input.calculatorId !== 'string') return { ok: false, error: 'Lead not found' }
  const currency = typeof input.currency === 'string' ? input.currency.trim().toLowerCase() : ''
  if (!isAskedCurrency(currency)) return { ok: false, error: 'Pick the currency' }
  const anchor = isAnchorId(input.anchor) ? input.anchor : 'realistic'

  const [settings, lead] = await Promise.all([
    loadCallGuide(owner),
    prismaClient.callIntelLead.findFirst({
      where: { id: leadId, userId: owner },
      select: { id: true, askedCalc: true, askedProblem: true, askedAt: true, askedCurrency: true },
    }),
  ])
  if (!lead) return { ok: false, error: 'Lead not found' }
  const calculator = settings.calculators.find((item) => item.id === input.calculatorId)
  if (!calculator) return { ok: false, error: 'That calculator was changed. Reload the page.' }

  const answers: Record<string, number> = {}
  for (const question of calculator.questions) {
    const value = input.answers?.[question.id]
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > answerMax(question.kind)) {
      return { ok: false, error: `Answer "${question.label}" first` }
    }
    answers[question.id] = value
  }
  const result = computeGuide(calculator, answers, settings, anchor)
  if (!result) return { ok: false, error: 'Answer every question first' }

  const entry: AskedCalc = {
    calculatorId: calculator.id,
    title: calculator.title,
    answers,
    anchor,
    percent: result.percent,
    currency,
    lost: Math.round(result.lost * 10) / 10,
    unit: calculator.unit,
    lossMonthly: Math.round(result.lossMonthly),
    recoveredMonthly: Math.round(result.recoveredMonthly),
    at: new Date().toISOString(),
  }
  // One per calculator; another currency can't be added up with this one, so it is replaced.
  const before = readAskedCalcs(lead.askedCalc)
  const kept = before.filter((calc) => calc.calculatorId !== calculator.id && calc.currency === currency)
  const calcs = [...kept, entry]
  const problemOf = (calc: AskedCalc) => settings.calculators.find((item) => item.id === calc.calculatorId)?.problem || calc.title
  // The problem line the guide wrote last time; if it's still there untouched, it's rewritten.
  const writtenByGuide = before.map(problemOf).join('\n')
  const ownWords = Boolean(lead.askedProblem?.trim()) && lead.askedProblem?.trim() !== writtenByGuide

  await prismaClient.callIntelLead.update({
    where: { id: lead.id },
    data: {
      askedCalc: asJson(calcs),
      ...askedTotals(calcs),
      askedCurrency: currency,
      askedPeriod: 'month',
      askedFrom: 'call',
      askedAt: lead.askedAt ?? new Date(),
      // Their own words win; otherwise the problem is the calculators' lines.
      ...(ownWords ? {} : { askedProblem: calcs.map(problemOf).join('\n') }),
    },
  })
  revalidatePath(`/lead/${lead.id}`)
  return { ok: true }
}

/** Take one worked-out result off the lead; their number is the sum of the rest. */
export async function removeLeadCalculation(leadId: string, calculatorId: string): Promise<Result> {
  const owner = await ownerId()
  if (!owner) return { ok: false, error: 'Sign in again' }
  if (!UUID_RE.test(leadId) || typeof calculatorId !== 'string') return { ok: false, error: 'Lead not found' }
  const [settings, lead] = await Promise.all([
    loadCallGuide(owner),
    prismaClient.callIntelLead.findFirst({ where: { id: leadId, userId: owner }, select: { id: true, askedCalc: true, askedProblem: true } }),
  ])
  if (!lead) return { ok: false, error: 'Lead not found' }
  const before = readAskedCalcs(lead.askedCalc)
  const calcs = before.filter((calc) => calc.calculatorId !== calculatorId)
  const problemOf = (calc: AskedCalc) => settings.calculators.find((item) => item.id === calc.calculatorId)?.problem || calc.title
  // The guide's own problem line follows the results; their own words stay.
  const writtenByGuide = Boolean(lead.askedProblem?.trim()) && lead.askedProblem?.trim() === before.map(problemOf).join('\n')
  const problem = writtenByGuide ? { askedProblem: calcs.length ? calcs.map(problemOf).join('\n') : null } : {}
  await prismaClient.callIntelLead.update({
    where: { id: lead.id },
    data: calcs.length
      ? { askedCalc: asJson(calcs), ...askedTotals(calcs), ...problem }
      : { askedCalc: Prisma.DbNull, askedCost: null, askedCurrency: null, askedPeriod: null, ...problem, ...(writtenByGuide ? { askedAt: null, askedFrom: null } : {}) },
  })
  revalidatePath(`/lead/${lead.id}`)
  return { ok: true }
}
