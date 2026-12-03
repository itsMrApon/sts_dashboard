'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Check, Copy, EyeOff, Link2, Loader2, Star, Trash2 } from 'lucide-react'
import { createReviewLink, deleteReviewRequest, saveReviewSettings, setReviewStatus } from '@/actions/reviews'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { guardAction } from '@/lib/clientActionErrors'
import type { ReviewView } from '@/lib/reviews/reviews'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import type { ReviewsData } from '../_lib/loadPartsData'

type Filter = 'new' | 'shown' | 'asked' | 'hidden'

const FILTERS: { id: Filter; label: string; status: ReviewView['status'] }[] = [
  { id: 'new', label: 'New', status: 'SUBMITTED' },
  { id: 'shown', label: 'On website', status: 'APPROVED' },
  { id: 'asked', label: 'Asked', status: 'REQUESTED' },
  { id: 'hidden', label: 'Hidden', status: 'HIDDEN' },
]

const EMPTY: Record<Filter, string> = {
  new: 'No new reviews. New ones wait here until you show or hide them.',
  shown: 'No reviews on your website yet. Show a new one, or ask a customer below.',
  asked: 'No open requests. Make a review link below and send it yourself.',
  hidden: 'Nothing hidden.',
}

const reviewLink = (baseUrl: string, token: string) => `${baseUrl.replace(/\/+$/, '')}/review/${token}`

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success('Link copied')
  } catch {
    toast.error('Copy did not work. Select the link and copy it.')
  }
}

function useReviewAction() {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const run = (action: () => ReturnType<typeof setReviewStatus>, fallback: string, after?: (token?: string) => void) =>
    startTransition(
      guardAction(async () => {
        const result = await action()
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        toast.success(result.message ?? fallback)
        after?.(result.token)
        router.refresh()
      }),
    )
  return { pending, run }
}

export function Stars({ rating, size = 'sm' }: { rating: number | null; size?: 'sm' | 'xs' }) {
  if (!rating) return null
  return (
    <span className="flex items-center gap-0.5" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((value) => (
        <Star
          key={value}
          className={cn(size === 'xs' ? 'h-3 w-3' : 'h-3.5 w-3.5', value <= rating ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground/40')}
          aria-hidden
        />
      ))}
    </span>
  )
}

/** Marketing → Reviews: what customers wrote, which show on the website, and asking automatically. */
export function ReviewsTab({ data }: { data: ReviewsData }) {
  const { pending, run } = useReviewAction()
  const count = (status: ReviewView['status']) => data.reviews.filter((review) => review.status === status).length
  const [filter, setFilter] = useState<Filter>(count('SUBMITTED') > 0 ? 'new' : 'shown')
  const [autoRequest, setAutoRequest] = useState(data.settings.autoRequest)
  const [delayDays, setDelayDays] = useState(String(data.settings.delayDays))
  const status = FILTERS.find((item) => item.id === filter)!.status
  const shown = data.reviews.filter((review) => review.status === status)

  const saveSettings = (next: { autoRequest: boolean; delayDays: string }) =>
    run(() => saveReviewSettings({ autoRequest: next.autoRequest, delayDays: Number(next.delayDays) || 0 }), next.autoRequest ? 'Buyers are asked automatically' : 'Saved')

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Which reviews">
        {FILTERS.map((item) => {
          const total = count(item.status)
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
              className={cn(
                'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors',
                filter === item.id ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
              )}
            >
              {item.label}
              <span className={cn('tabular-nums', item.id === 'new' && total > 0 && 'text-amber-600 dark:text-amber-400')}>{total}</span>
            </button>
          )
        })}
      </div>

      {shown.length ? (
        <ul className="divide-border flex flex-col divide-y">
          {shown.map((review) => (
            <li key={review.id} className="flex flex-col gap-1.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <p className="text-foreground text-[13.5px] font-semibold tracking-[-0.015em]" dir="auto">
                  {review.customerName || 'A customer'}
                </p>
                <Stars rating={review.rating} />
              </div>
              {review.projectTitle ? <p className="text-muted-foreground text-[11px]">{review.projectTitle}</p> : null}
              {review.text ? (
                <p className="text-muted-foreground text-[12.5px] leading-relaxed whitespace-pre-wrap" dir="auto">
                  {review.text}
                </p>
              ) : null}
              <div className="mt-1 flex flex-wrap gap-1.5">
                {review.status === 'SUBMITTED' || review.status === 'HIDDEN' ? (
                  <Button size="sm" className="h-7 px-3 text-xs" disabled={pending} onClick={() => run(() => setReviewStatus({ id: review.id, status: 'APPROVED' }), 'Shown on your website')}>
                    <Check className="h-3.5 w-3.5" aria-hidden />
                    Show on website
                  </Button>
                ) : null}
                {review.status === 'SUBMITTED' || review.status === 'APPROVED' ? (
                  <Button size="sm" variant="ghost" className="h-7 px-3 text-xs" disabled={pending} onClick={() => run(() => setReviewStatus({ id: review.id, status: 'HIDDEN' }), 'Hidden')}>
                    <EyeOff className="h-3.5 w-3.5" aria-hidden />
                    Hide
                  </Button>
                ) : null}
                {review.status === 'REQUESTED' ? (
                  <>
                    <Button size="sm" variant="outline" className="h-7 px-3 text-xs" onClick={() => void copy(reviewLink(data.baseUrl, review.token))}>
                      <Copy className="h-3.5 w-3.5" aria-hidden />
                      Copy link
                    </Button>
                    <Button size="sm" variant="ghost" className="h-7 px-3 text-xs" disabled={pending} onClick={() => run(() => deleteReviewRequest({ id: review.id }), 'Request removed')}>
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      Remove
                    </Button>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground px-1 py-5 text-center text-[12.5px]">{EMPTY[filter]}</p>
      )}

      <div className="bg-muted/30 flex flex-col gap-2 rounded-xl border p-3">
        <label className="flex items-center justify-between gap-3">
          <span>
            <span className="block text-[13px] font-medium">Ask buyers automatically</span>
            <span className="text-muted-foreground block text-[11.5px]">Emails a review link after an order is paid.</span>
          </span>
          <Switch
            checked={autoRequest}
            disabled={pending}
            aria-label="Ask buyers automatically"
            onCheckedChange={(next) => {
              setAutoRequest(next)
              saveSettings({ autoRequest: next, delayDays })
            }}
          />
        </label>
        {autoRequest ? (
          <label className="text-muted-foreground flex items-center gap-2 text-[12px]">
            Wait
            <Input
              type="number"
              min={0}
              max={30}
              value={delayDays}
              onChange={(event) => setDelayDays(event.target.value)}
              onBlur={() => delayDays !== String(data.settings.delayDays) && saveSettings({ autoRequest, delayDays })}
              className="h-7 w-14 text-xs"
              aria-label="Days to wait after payment"
            />
            days after payment
          </label>
        ) : null}
        <p className="text-muted-foreground text-[11px]">
          Needs the buyer&apos;s email and your email connected in{' '}
          <a href="/integrations/email" className="underline">
            Integrations → Email
          </a>
          .
        </p>
      </div>
    </div>
  )
}

/** The Reviews footer: make a private review link to send yourself (WhatsApp, email, in person). */
export function AskForReview({ baseUrl }: { baseUrl: string }) {
  const { pending, run } = useReviewAction()
  const [customerName, setCustomerName] = useState('')
  const [newLink, setNewLink] = useState<string | null>(null)

  return (
    <form
      className="bg-muted/30 flex flex-col gap-2 border-t px-5 py-3.5"
      onSubmit={(event) => {
        event.preventDefault()
        run(() => createReviewLink({ customerName }), 'Link ready', (token) => {
          if (token) setNewLink(reviewLink(baseUrl, token))
          setCustomerName('')
        })
      }}
    >
      <label htmlFor="ask-a-customer" className="text-muted-foreground text-[10.5px] font-semibold tracking-[0.12em] uppercase">
        Ask a customer
      </label>
      <div className="flex gap-2">
        <Input
          id="ask-a-customer"
          value={customerName}
          onChange={(event) => setCustomerName(event.target.value)}
          placeholder="Customer name (optional)"
          maxLength={100}
          dir="auto"
          className="h-8 text-[13px]"
        />
        <Button type="submit" size="sm" className="h-8" disabled={pending}>
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Link2 className="h-3.5 w-3.5" aria-hidden />}
          Make link
        </Button>
      </div>
      {newLink ? (
        <div className="flex items-center gap-2">
          <code className="bg-muted min-w-0 flex-1 truncate rounded-md px-2 py-1.5 font-mono text-[11px]">{newLink}</code>
          <Button type="button" size="sm" variant="outline" className="h-7" onClick={() => void copy(newLink)} aria-label="Copy review link">
            <Copy className="h-3.5 w-3.5" aria-hidden />
          </Button>
        </div>
      ) : null}
    </form>
  )
}
