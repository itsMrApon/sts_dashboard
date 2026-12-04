'use client'
import { User } from '.prisma/client'
import React from 'react'
import { usePathname } from 'next/navigation'
import STS2 from '@/icons/sts-2'
import { cn } from '@/lib/utils'
import { MessagesButton } from '@/components/messages/MessagesButton'
import { NotificationCenter } from '@/components/notifications/NotificationCenter'
import { sidebarData } from '@/lib/data'


/** The pill names the area by what it does (Sales, Support…), not by its route. */
function areaName(pathname: string): string {
  const segment = `/${pathname.split('/')[1] ?? ''}`
  return sidebarData.find((item) => item.link === segment)?.title ?? segment.slice(1)
}

type Props = {
  user: User
}

const Header = ({ user }: Props) => {
  const pathname = usePathname()
  // /home (cubes), /projects (the full-bleed carousel) and the questions pages (the project's graded
  // cover) draw their background behind the header, so the bar is see-through there. It still stays
  // pinned like everywhere else: only the three buttons show over the page as it scrolls, and the
  // clear bar between them lets taps through to the page underneath.
  const overHero = pathname === '/home' || /^\/projects(\/questions|\/[^/]+\/questions)?$/.test(pathname)
  return (
    <div
      className={cn(
        'sticky top-0 z-30 w-full px-0 md:px-4 pt-4 md:pt-10 pb-3 md:pb-4 flex justify-between items-center gap-3 md:gap-4',
        overHero ? 'pointer-events-none bg-transparent [&>*]:pointer-events-auto' : 'bg-background',
      )}
    >
        <div className="px-4 py-2 flex justify-center text-bold items-center rounded-xl bg-background border border-border text-primary capitalize">
          {areaName(pathname)}
        </div>
        {/* create todo and create a booking button */}
        <div className="flex gap-3 md:gap-6 items-center">
          {/* The STS logo is every creator's notification centre (and Subscribe on the free plan). */}
          <NotificationCenter logo={<STS2 className="w-8 h-8" />} subscribed={Boolean(user.subscription)} />
          {/* Every conversation (WhatsApp, Instagram, website, projects, email) opens from here. */}
          <MessagesButton />

        </div>
    </div>
  )
}

export default Header