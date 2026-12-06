'use client'

import Link from 'next/link'
import { ArrowUpRight, FileText } from 'lucide-react'
import { StudioSection } from '@/components/services/studio/StudioPrimitives'
import { cn } from '@/lib/utils'

/** Support → Tour: the website tour's pages, each linking to where the Tour assistant edits it. */
export function TourPagesSummary({
  guideName,
  editHref,
  pages,
}: {
  guideName: string | null
  editHref: string
  pages: { slug: string; label: string; on: boolean; href: string }[]
}) {
  return (
    <StudioSection
      id="pages"
      icon={FileText}
      accent="violet"
      title="Pages"
      description={
        guideName
          ? `${guideName} builds and edits the tour: its pages and what it says at each section.`
          : 'Make a Tour assistant: it builds the tour from your website pages.'
      }
      action={
        <Link
          href={editHref}
          className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-sm transition-colors hover:bg-muted/60"
        >
          {guideName ? `Edit in ${guideName}` : 'Make a Tour assistant'}
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      }
    >
      {pages.length ? (
        <ul className="flex flex-wrap gap-2">
          {pages.map((page) => (
            <li key={page.slug}>
              <Link
                href={page.href}
                className="flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
              >
                <span aria-hidden className={cn('h-1.5 w-1.5 rounded-full', page.on ? 'bg-emerald-500' : 'bg-zinc-500')} />
                {page.label}
                <span className="text-xs">· {page.on ? 'on' : 'off'}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No pages yet.</p>
      )}
    </StudioSection>
  )
}
