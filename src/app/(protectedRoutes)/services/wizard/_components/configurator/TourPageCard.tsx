'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { FileText, Loader2, Trash2 } from 'lucide-react'
import { toast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { deleteWebsiteTourPage } from '@/actions/voiceWizard'
import { StudioSection } from '@/components/services/studio/StudioPrimitives'
import { isPagePattern, pageLabel } from '@/lib/wizard/tourPages'

/**
 * Which page of your website this part of the tour plays on, and the tour spots (`data-sts-step`)
 * on it. Your site picks the page by the visitor's address.
 */
export function TourPageCard({
  slug,
  page,
  afterRemove,
}: {
  slug: string
  page: { pagePath: string; sections: string[] }
  afterRemove?: string
}) {
  const router = useRouter()
  const [removing, startRemoving] = useTransition()
  const [confirming, setConfirming] = useState(false)

  const remove = () => {
    setConfirming(false)
    startRemoving(async () => {
      const result = await deleteWebsiteTourPage(slug).catch(() => null)
      if (result?.ok) {
        toast.success(`${result.pagePath} removed`)
        if (afterRemove) router.push(afterRemove)
        router.refresh()
      } else toast.error(result && !result.ok ? result.error : 'Couldn’t remove it. Try again.')
    })
  }

  return (
    <StudioSection
      id="page"
      icon={FileText}
      accent="violet"
      title="Page"
      description="The page of your website these sections are on."
      action={
        confirming ? null : (
          <Button variant="outline" size="sm" onClick={() => setConfirming(true)} disabled={removing}>
            {removing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Trash2 className="mr-1.5 h-4 w-4" />}
            Remove page
          </Button>
        )
      }
    >
      {confirming ? (
        <div role="alertdialog" aria-label="Remove this page" className="flex flex-wrap items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2.5">
          <p className="min-w-0 flex-1 text-sm">
            Remove {pageLabel(page.pagePath)} from the tour? Its lines are deleted. You can add the page again from its link.
          </p>
          <Button variant="destructive" size="sm" onClick={remove}>
            Yes, remove
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
        </div>
      ) : null}
      <p className="text-sm">
        <span className="text-muted-foreground">Plays on</span> <code>{page.pagePath}</code>
        {page.pagePath === '/' ? <span className="text-muted-foreground"> (your home page)</span> : null}
      </p>
      <div className="space-y-2">
        <p className="text-sm font-medium">Tour spots on this page</p>
        {page.sections.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {page.sections.map((name) => (
              <li key={name} className="rounded-full border border-border px-2.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                {name}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">
            {isPagePattern(page.pagePath)
              ? 'Pages under this pattern list their spots once visitors open them.'
              : 'None found yet. Wrap each section of the page in data-sts-step="name".'}
          </p>
        )}
      </div>
    </StudioSection>
  )
}
