'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Plus, X } from 'lucide-react'
import { toast } from '@/lib/toast'
import { addWebsiteTourPage } from '@/actions/voiceWizard'

/** "+ Page": a tour for another page of your website. Pages your site already reported are offered. */
export function AddTourPage({ suggestions }: { suggestions: string[] }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [path, setPath] = useState('')
  const [pending, startTransition] = useTransition()

  const add = () =>
    startTransition(async () => {
      const result = await addWebsiteTourPage({ path }).catch(() => null)
      if (result?.ok) {
        toast.success(`Tour added for ${result.pagePath}`)
        setOpen(false)
        setPath('')
        router.push(`/services/wizard?page=${encodeURIComponent(result.slug)}`)
        router.refresh()
      } else toast.error(result && !result.ok ? result.error : 'Couldn’t add it. Try again.')
    })

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex shrink-0 items-center gap-1 rounded-full border border-dashed border-border px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden />
        Page
      </button>
    )
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (path.trim()) add()
      }}
      className="flex shrink-0 items-center gap-1 rounded-full border border-border py-0.5 pl-3 pr-0.5"
    >
      <label htmlFor="new-tour-page" className="sr-only">
        Page of your website
      </label>
      <input
        id="new-tour-page"
        autoFocus
        value={path}
        onChange={(e) => setPath(e.target.value)}
        placeholder="/pricing or /blog/*"
        list={suggestions.length ? 'seen-website-pages' : undefined}
        maxLength={200}
        className="h-7 w-40 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
      />
      {suggestions.length ? (
        <datalist id="seen-website-pages">
          {suggestions.map((suggestion) => (
            <option key={suggestion} value={suggestion} />
          ))}
        </datalist>
      ) : null}
      <button
        type="submit"
        disabled={pending || !path.trim()}
        className="flex h-7 items-center rounded-full bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-50"
      >
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-label="Adding" /> : 'Add'}
      </button>
      <button type="button" onClick={() => setOpen(false)} aria-label="Cancel" className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted/60">
        <X className="h-3.5 w-3.5" />
      </button>
    </form>
  )
}
