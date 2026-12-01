'use client'

import { PageViewport } from '@/components/ReusableComponent/PageViewport'
import type { ReactNode } from 'react'

type Props = {
  children: ReactNode
  /** Cancel the layout's 16px side padding, so the page runs from edge to edge of the screen. */
  fullBleed?: boolean
}

/** @deprecated Prefer PageViewport — kept for lead route imports. */
export function LeadViewport({ children, fullBleed = false }: Props) {
  // 16px under the box on desktop (default 40 left a dark band below the list).
  return (
    <PageViewport bottomPad={16} className={fullBleed ? '-mx-4 flex min-h-0 w-[calc(100%+2rem)] flex-col overflow-hidden' : undefined}>
      {children}
    </PageViewport>
  )
}
