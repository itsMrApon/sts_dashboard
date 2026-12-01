import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'
import { PageViewport } from '@/components/ReusableComponent/PageViewport'
import { BRAIN_PARTS } from './_lib/brainParts'
import { loadBrainSummary } from './_lib/loadBrainSummary'
import { BrainMap } from './_components/BrainMap'

/**
 * AI Agents → Brain: what every assistant knows about the business (Menu, Docs, Links, Live,
 * Contact, Reviews), as a workflow tree. Each card opens its editor.
 */
export default async function BrainPage() {
  const summary = await loadBrainSummary()

  return (
    <PageViewport bottomPad={16} className="flex min-h-0 w-full flex-col md:-mt-6">
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-3 pb-2">
        <div className="min-w-0 space-y-1">
          <Link href="/ai-agents" className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs transition-colors">
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            AI Agents
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Brain</h1>
          <p className="text-muted-foreground text-sm">What every assistant knows about {summary.businessName}. Click a card to edit it.</p>
        </div>
        <nav aria-label="Brain parts" className="hidden flex-wrap gap-1.5 md:flex">
          {BRAIN_PARTS.map((part) => (
            <Link
              key={part.id}
              href={part.href}
              title={part.hint}
              className="border-border bg-background hover:bg-muted inline-flex h-8 items-center rounded-full border px-3 text-[12.5px] font-medium transition-colors"
            >
              {part.label}
            </Link>
          ))}
        </nav>
      </header>
      <div className="border-border bg-muted/20 min-h-0 flex-1 overflow-y-auto rounded-2xl border md:overflow-hidden">
        <BrainMap summary={summary} />
      </div>
    </PageViewport>
  )
}
