import type { ReactNode } from 'react'
import Link from 'next/link'
import { Globe2 } from 'lucide-react'
import { WebsiteConnectionProvider } from '@/components/services/connection/WebsiteConnection'
import { cn } from '@/lib/utils'
import { loadServicesContext } from '../../../services/_lib/servicesContext'
import { BrainSubnav } from './BrainSubnav'

function hostOf(origin: string): string {
  try {
    return new URL(origin).host
  } catch {
    return origin
  }
}

/**
 * Header + section nav for every Brain page (Menu, Docs, Links, Live, Contact, Reviews). The website
 * connection gate stays: Save & publish still pushes this content to the connected website.
 */
export async function BrainShell({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  const { business, connection } = await loadServicesContext()

  return (
    <WebsiteConnectionProvider roomName={business.roomName} initial={connection}>
      <div className="flex w-full flex-col gap-6">
        <div className="border-border flex flex-col gap-4 border-b pb-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-primary text-xs font-medium tracking-widest uppercase">{business.name} · Brain</p>
                <Link
                  href="/services/connection"
                  title={connection.localOnly ? 'Only localhost is allowed: add your live website address' : undefined}
                  className={cn(
                    'flex max-w-[220px] items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors',
                    connection.connected && !connection.localOnly
                      ? 'border-emerald-500/30 text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400'
                      : 'border-amber-500/40 text-amber-600 hover:bg-amber-500/10 dark:text-amber-400',
                  )}
                >
                  <Globe2 className="h-3 w-3 shrink-0" aria-hidden />
                  <span className="truncate">
                    {connection.origin ? hostOf(connection.origin) : 'Connect website'}
                    {connection.localOnly ? ' · add live site' : ''}
                  </span>
                </Link>
              </div>
              <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            </div>
            {actions}
          </div>
          <BrainSubnav />
        </div>
        {children}
      </div>
    </WebsiteConnectionProvider>
  )
}
