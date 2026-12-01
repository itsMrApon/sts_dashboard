import type { ReactNode } from 'react'
import Link from 'next/link'
import { GradedBackdrop } from '@/components/ui/hero-carousel'
import { cn } from '@/lib/utils'
import { MONO_LABEL, type ProjectLook } from '../_lib/projectLook'

const NAV_LINK = cn(MONO_LABEL, 'underline-offset-[6px] opacity-75 transition-opacity hover:opacity-100 hover:underline')

/**
 * A questions page as the next frame of the Projects carousel: the project's graded cover fills the
 * content area (under the see-through header) and the page reads in the carousel's type.
 */
export function QuestionsShell({
  look,
  eyebrow,
  title,
  subtitle,
  showConversations = false,
  children,
}: {
  look: ProjectLook
  /** Small mono line above the title, e.g. "Questions · Webinar". */
  eyebrow: string
  title: string
  subtitle: string
  showConversations?: boolean
  children: ReactNode
}) {
  return (
    <>
      <div className="fixed inset-x-0 top-0 bottom-14 z-0 md:bottom-0 md:left-28">
        <GradedBackdrop image={look.image} accent={look.accent} />
      </div>
      <div className="relative z-10 mx-auto flex w-full max-w-3xl flex-col gap-8 py-2 text-white">
        <nav aria-label="Back" className="flex flex-wrap items-center gap-x-7 gap-y-2">
          <Link href="/projects" className={NAV_LINK}>
            ← Projects
          </Link>
          {showConversations ? (
            <Link href="/projects?inbox=1" className={NAV_LINK}>
              Conversations
            </Link>
          ) : null}
        </nav>
        <header className="space-y-3">
          <p className={cn(MONO_LABEL, 'opacity-80')}>{eyebrow}</p>
          {/* Titles stay exactly as written (Bangla included). */}
          <h1 className="text-4xl leading-[0.95] font-semibold tracking-[-0.03em] break-words md:text-6xl">{title}</h1>
          <p className="max-w-xl text-sm text-white/75">{subtitle}</p>
        </header>
        {children}
      </div>
    </>
  )
}
