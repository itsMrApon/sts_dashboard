'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { FileText, Loader2, Trash2 } from 'lucide-react'
import { toast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { deleteWebsiteTourPage, setWebsiteTourPage } from '@/actions/voiceWizard'
import { Field, StudioSection } from '@/components/services/studio/StudioPrimitives'
import { isPagePattern, pageLabel } from '@/lib/wizard/tourPages'

/**
 * Which page of your website this tour plays on, and the tour spots the SDK found there. A pattern
 * (`/blog/*`) covers every page that shares one layout.
 */
export function TourPageCard({ slug, page }: { slug: string; page: { pagePath: string; sections: string[]; isHome: boolean } }) {
  const router = useRouter()
  const [path, setPath] = useState(page.pagePath)
  const [saving, startSaving] = useTransition()
  const [removing, startRemoving] = useTransition()
  const changed = path.trim() !== page.pagePath

  const save = () =>
    startSaving(async () => {
      const result = await setWebsiteTourPage(slug, path).catch(() => null)
      if (result?.ok) {
        setPath(result.pagePath)
        toast.success(`Now plays on ${pageLabel(result.pagePath)}`)
        router.refresh()
      } else toast.error(result && !result.ok ? result.error : 'Couldn’t save. Try again.')
    })

  const remove = () => {
    if (!window.confirm(`Remove the tour for ${pageLabel(page.pagePath)}? Its steps are deleted.`)) return
    startRemoving(async () => {
      const result = await deleteWebsiteTourPage(slug).catch(() => null)
      if (result?.ok) {
        toast.success('Page removed')
        router.push('/services/wizard')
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
      description="The page of your website this tour plays on. Your site picks it by the visitor's address."
      action={
        page.isHome ? null : (
          <Button variant="outline" size="sm" onClick={remove} disabled={removing}>
            {removing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Trash2 className="mr-1.5 h-4 w-4" />}
            Remove page
          </Button>
        )
      }
    >
      {page.isHome ? (
        <p className="text-sm">
          <span className="text-muted-foreground">Plays on</span> <code>/</code> <span className="text-muted-foreground">(your home page)</span>
        </p>
      ) : (
        <Field label="Page address" htmlFor="tour-page-path" hint="A path like /pricing, or /blog/* for every page under /blog.">
          <div className="flex gap-2">
            <Input id="tour-page-path" value={path} maxLength={200} onChange={(e) => setPath(e.target.value)} placeholder="/pricing" />
            <Button size="sm" className="h-9" onClick={save} disabled={!changed || saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}
            </Button>
          </div>
        </Field>
      )}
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
              : 'None seen yet. Tag sections with data-sts-step="…", then open this page with @sts-ai/sdk 1.1: they show here and in each step.'}
          </p>
        )}
      </div>
    </StudioSection>
  )
}
