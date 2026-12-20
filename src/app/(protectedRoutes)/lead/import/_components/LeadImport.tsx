'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { formatDistanceToNow } from 'date-fns'
import { ArrowUpRight, Check, Copy, FileSpreadsheet, FileUp, FolderOpen, Loader2, MapPin, Send, Video } from 'lucide-react'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { guardAction } from '@/lib/clientActionErrors'
import { PlainControls } from '@/components/sakuga/SakugaScope'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { ClipPathLinks, type ClipPathTile } from '@/components/ui/clip-path-links'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { syncRecentFathomMeetings } from '@/actions/callIntel'
import { setDefaultSearchWorkflowAction } from '@/actions/defaultSearch'
import { readLeadAppForImport } from '@/actions/leadApps'
import { getN8nScripts, getN8nWebhookUrl, readGoogleDriveLink, runN8nScriptForLeads } from '@/actions/leadIntel'
import { LEAD_APP_INFO, LEAD_APP_MAPPING, type LeadAppKind } from '@/lib/leads/import/leadAppInfo'
import type { LeadIntelData } from '@/lib/leads/import/leadIntelData'
import type { N8nScript } from '@/lib/leads/import/n8nScripts'
import { defaultSearchInputs, searchTypes } from '@/lib/leads/searchTypes'
import { sheetFromCsv } from '@/lib/leads/import/parseCsv'
import {
  IMPORT_FIELDS,
  LEAD_APP_LABEL,
  type ImportApp,
  type ImportColumnMapping,
  type MappedLeadRow,
} from '@/lib/leads/import/leadImportApps'
import { ImportMappingDialog, type PendingSheet } from '../../_components/intel/ImportMappingDialog'
import { LEAD_INTEGRATION_LINKS } from '../../_components/leadIntegrationLinks'
import { MapsPanel, defaultSearchState } from './MapsPanel'

/** Every place leads come in from, in the order the grid shows them. */
type App = 'N8N' | 'FATHOM' | 'GOOGLE_MAPS' | 'GOOGLE_DRIVE' | 'CSV' | 'SELLBIRD' | 'TWENTY' | 'LISTMONK' | 'MAUTIC'

/** Three rows of different widths: the two feeds that keep bringing leads in, then one-off imports, then your own apps. */
const ROWS: App[][] = [
  ['GOOGLE_MAPS', 'FATHOM'],
  ['N8N', 'GOOGLE_DRIVE', 'CSV', 'SELLBIRD'],
  ['TWENTY', 'LISTMONK', 'MAUTIC'],
]

const APP_LABEL: Record<App, string> = {
  N8N: 'n8n',
  FATHOM: 'Fathom',
  GOOGLE_MAPS: 'Google Maps',
  GOOGLE_DRIVE: 'Google Drive',
  CSV: 'CSV file',
  SELLBIRD: 'Sellbird',
  TWENTY: 'Twenty',
  LISTMONK: 'listmonk',
  MAUTIC: 'Mautic',
}

const APP_HINT: Record<App, string> = {
  N8N: 'run one of your workflows',
  FATHOM: 'bring in recent calls',
  GOOGLE_MAPS: 'find businesses near you',
  GOOGLE_DRIVE: 'a shared Sheet or CSV',
  CSV: 'any spreadsheet export',
  SELLBIRD: 'a Sellbird export',
  TWENTY: 'people from your CRM',
  LISTMONK: 'newsletter subscribers',
  MAUTIC: 'marketing contacts',
}

/** One-colour brand logos (paths from Simple Icons, CC0), drawn in currentColor. */
const BRAND_PATH = {
  n8n: 'M21.4737 5.6842c-1.1772 0-2.1663.8051-2.4468 1.8947h-2.8955c-1.235 0-2.289.893-2.492 2.111l-.1038.623a1.263 1.263 0 0 1-1.246 1.0555H11.289c-.2805-1.0896-1.2696-1.8947-2.4468-1.8947s-2.1663.8051-2.4467 1.8947H4.973c-.2805-1.0896-1.2696-1.8947-2.4468-1.8947C1.1311 9.4737 0 10.6047 0 12s1.131 2.5263 2.5263 2.5263c1.1772 0 2.1663-.8051 2.4468-1.8947h1.4223c.2804 1.0896 1.2696 1.8947 2.4467 1.8947 1.1772 0 2.1663-.8051 2.4468-1.8947h1.0008a1.263 1.263 0 0 1 1.2459 1.0555l.1038.623c.203 1.218 1.257 2.111 2.492 2.111h.3692c.2804 1.0895 1.2696 1.8947 2.4468 1.8947 1.3952 0 2.5263-1.131 2.5263-2.5263s-1.131-2.5263-2.5263-2.5263c-1.1772 0-2.1664.805-2.4468 1.8947h-.3692a1.263 1.263 0 0 1-1.246-1.0555l-.1037-.623A2.52 2.52 0 0 0 13.9607 12a2.52 2.52 0 0 0 .821-1.4794l.1038-.623a1.263 1.263 0 0 1 1.2459-1.0555h2.8955c.2805 1.0896 1.2696 1.8947 2.4468 1.8947 1.3952 0 2.5263-1.131 2.5263-2.5263s-1.131-2.5263-2.5263-2.5263m0 1.2632a1.263 1.263 0 0 1 1.2631 1.2631 1.263 1.263 0 0 1-1.2631 1.2632 1.263 1.263 0 0 1-1.2632-1.2632 1.263 1.263 0 0 1 1.2632-1.2631M2.5263 10.7368A1.263 1.263 0 0 1 3.7895 12a1.263 1.263 0 0 1-1.2632 1.2632A1.263 1.263 0 0 1 1.2632 12a1.263 1.263 0 0 1 1.2631-1.2632m6.3158 0A1.263 1.263 0 0 1 10.1053 12a1.263 1.263 0 0 1-1.2632 1.2632A1.263 1.263 0 0 1 7.579 12a1.263 1.263 0 0 1 1.2632-1.2632m10.1053 3.7895a1.263 1.263 0 0 1 1.2631 1.2632 1.263 1.263 0 0 1-1.2631 1.2631 1.263 1.263 0 0 1-1.2632-1.2631 1.263 1.263 0 0 1 1.2632-1.2632',
  twenty: 'M20.97 0H3.03A3.03 3.03 0 0 0 0 3.03v17.94A3.03 3.03 0 0 0 3.03 24h17.94A3.03 3.03 0 0 0 24 20.97V3.03A3.03 3.03 0 0 0 20.97 0ZM4.813 8.936a2.376 2.376 0 0 1 2.374-2.375h4.573c.067 0 .129.04.157.103a.172.172 0 0 1-.03.185l-1.002 1.088a.924.924 0 0 1-.678.299H7.2a.713.713 0 0 0-.713.713v1.796a.418.418 0 0 1-.418.419h-.836a.418.418 0 0 1-.419-.419V8.936zm14.224 6.128a2.376 2.376 0 0 1-2.374 2.375h-1.944a2.376 2.376 0 0 1-2.375-2.375v-3.401c0-.231.087-.454.243-.625l1.134-1.23a.172.172 0 0 1 .298.115v5.13c0 .393.32.713.713.713h1.92c.393 0 .713-.32.713-.713V8.949a.713.713 0 0 0-.713-.713h-2.233c-.255 0-.499.108-.674.295l-6.658 7.235h4c.232 0 .419.187.419.418v.837a.418.418 0 0 1-.419.418h-5.39a.886.886 0 0 1-.886-.886v-.443c0-.223.083-.436.234-.6l7.465-8.109a2.603 2.603 0 0 1 1.916-.84h2.235a2.376 2.376 0 0 1 2.375 2.375v6.128z',
  listmonk: 'M12 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0m0 5.1953A6.8047 6.8047 0 0 1 18.8047 12 6.8047 6.8047 0 0 1 12 18.8047 6.8047 6.8047 0 0 1 5.1953 12 6.8047 6.8047 0 0 1 12 5.1953',
  mautic: 'M12 0C5.394 0 0 5.374 0 12s5.394 12 12 12c6.626 0 12-5.394 12-11.98a11.88 11.88 0 0 0-.727-4.12.815.815 0 0 0-1.05-.486.815.815 0 0 0-.486 1.05c.425 1.132.627 2.324.627 3.556 0 5.717-4.647 10.364-10.364 10.364-5.717 0-10.363-4.647-10.363-10.364C1.637 6.303 6.283 1.657 12 1.657c1.374 0 2.707.262 3.98.787A.843.843 0 0 0 17.05 2a.843.843 0 0 0-.444-1.07A11.588 11.588 0 0 0 12 0zm8.08 4.323-3.595.707.646.647L12 11.111 7.616 6.606 5.091 17.051h2.343l1.394-5.799L12 14.707l6.788-7.394.646.667zm-2.828 6.445-1.858 1.94 1.03 4.343h2.344z',
} as const

function BrandMark({ brand }: { brand: keyof typeof BRAND_PATH }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d={BRAND_PATH[brand]} />
    </svg>
  )
}

/** Black and white marks: they take the tile's colour, and invert with it on hover. */
const APP_ICON: Record<App, ReactNode> = {
  N8N: <BrandMark brand="n8n" />,
  FATHOM: <Video aria-hidden />,
  GOOGLE_MAPS: <MapPin aria-hidden />,
  GOOGLE_DRIVE: <FolderOpen aria-hidden />,
  CSV: <FileSpreadsheet aria-hidden />,
  SELLBIRD: <Send aria-hidden />,
  TWENTY: <BrandMark brand="twenty" />,
  LISTMONK: <BrandMark brand="listmonk" />,
  MAUTIC: <BrandMark brand="mautic" />,
}

/** The apps that are a self-hosted account, by their Integrations kind. */
const SERVER_APP: Partial<Record<App, LeadAppKind>> = { TWENTY: 'twenty', LISTMONK: 'listmonk', MAUTIC: 'mautic' }

/** Where to connect each app that needs it. */
const CONNECT_LINK: Partial<Record<App, string>> = {
  N8N: '/integrations/partners?kind=n8n',
  FATHOM: LEAD_INTEGRATION_LINKS.fathom,
  GOOGLE_MAPS: LEAD_INTEGRATION_LINKS.serper,
  TWENTY: '/integrations/twenty',
  LISTMONK: '/integrations/listmonk',
  MAUTIC: '/integrations/mautic',
}

const FATHOM_RANGES = [
  { days: 7, label: 'Last 7 days' },
  { days: 30, label: 'Last month' },
  { days: 90, label: 'Last 3 months' },
] as const

const ago = (iso: string | null | undefined) => (iso ? formatDistanceToNow(new Date(iso), { addSuffix: true }) : null)

type PendingImport = PendingSheet & { app: ImportApp }

const SHEET_BADGE: Record<ImportApp, string> = {
  GOOGLE_DRIVE: 'GD',
  SELLBIRD: 'SB',
  N8N: 'n8n',
  CSV: 'CSV',
  TWENTY: '20',
  LISTMONK: 'lm',
  MAUTIC: 'M',
}

/**
 * Lead → Import: every place leads come in from, as a grid, beside the Default search that
 * collects leads every morning. A tile opens its own small import: run an n8n workflow, bring in Fathom calls, find businesses on Maps, read a Drive
 * link or a file, or read the contacts in the creator's own Twenty, listmonk or Mautic. What comes
 * back is matched to lead fields before anything is saved. Apps not connected yet send you to
 * Integrations.
 */
export function LeadImport({ data }: { data: LeadIntelData }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [open, setOpen] = useState<App | null>(null)
  const [sheet, setSheet] = useState<PendingImport | null>(null)
  const [busy, setBusy] = useState(false)

  const connected: Record<App, boolean> = {
    N8N: data.n8n.connected,
    FATHOM: data.fathom.connected,
    GOOGLE_MAPS: data.maps.serperConfigured,
    GOOGLE_DRIVE: true,
    CSV: true,
    SELLBIRD: true,
    TWENTY: Boolean(data.leadApps.twenty),
    LISTMONK: Boolean(data.leadApps.listmonk),
    MAUTIC: Boolean(data.leadApps.mautic),
  }
  /** Files need no account, so they get no dot. */
  const needsAccount = (app: App) => app !== 'GOOGLE_DRIVE' && app !== 'CSV' && app !== 'SELLBIRD'

  function openSheet(app: ImportApp, title: string, headers: string[], rows: string[][], fallbackMapping: ImportColumnMapping = {}) {
    if (headers.length === 0 || rows.length === 0) {
      toast.error('There are no rows under the header.')
      return
    }
    setOpen(null)
    setSheet({
      app,
      title,
      badge: SHEET_BADGE[app],
      headers,
      rows,
      saved: data.mappings[app] ?? fallbackMapping,
      confirmLabel: `Import ${rows.length.toLocaleString()} ${rows.length === 1 ? 'lead' : 'leads'}`,
    })
  }

  async function importSheet(mapping: ImportColumnMapping) {
    if (!sheet) return
    const indexOf = IMPORT_FIELDS.map((field) => [field, mapping[field] ? sheet.headers.indexOf(mapping[field]!) : -1] as const)
    const rows: MappedLeadRow[] = sheet.rows.map((cells) => {
      const row: MappedLeadRow = {}
      for (const [field, index] of indexOf) if (index >= 0 && cells[index]?.trim()) row[field] = cells[index]
      return row
    })
    setBusy(true)
    try {
      const res = await fetch('/api/leads/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ app: sheet.app, label: sheet.title, mapping, rows }),
      })
      const body = (await res.json().catch(() => null)) as
        | { ok: true; batchId: string; created: number; updated: number; skipped: number }
        | { error?: string }
        | null
      if (!res.ok || !body || !('ok' in body)) {
        toast.error((body && 'error' in body && body.error) || 'The import failed. Try again.')
        return
      }
      const parts = [`${body.created} new`]
      if (body.updated) parts.push(`${body.updated} already in your leads`)
      if (body.skipped) parts.push(`${body.skipped} skipped`)
      toast.success(`Imported from ${LEAD_APP_LABEL[sheet.app]}`, {
        description: parts.join(' · '),
        action: { label: 'Open in List', onClick: () => router.push(`/lead/list?batch=import:${body.batchId}`) },
      })
      setSheet(null)
      router.refresh()
    } catch {
      toast.error('Connection lost. Check your internet and try again.')
    } finally {
      setBusy(false)
    }
  }

  const search = data.defaultSearch
  const n8nDaily = data.n8n.connected && Boolean(search.find.n8nScriptId)
  const mapsState = defaultSearchState(search, data.maps.serperConfigured || n8nDaily)
  const types = searchTypes(search.niche)
  /** The two feeds keep running, so their tiles say where they stand. */
  const feedDetail: Partial<Record<App, ReactNode>> = {
    GOOGLE_MAPS: (
      <>
        {types.length && search.location ? (
          <span className="block">
            {types.slice(0, 2).join(', ')}
            {types.length > 2 ? ` +${types.length - 2}` : ''} · {search.location}
          </span>
        ) : null}
        <span className="block">{mapsState.line}</span>
      </>
    ),
    FATHOM: data.fathom.connected ? (
      <>
        <span className="block">New calls come in by themselves</span>
        <span className="block">{data.fathom.lastCallAt ? `Last call ${ago(data.fathom.lastCallAt)}` : 'No calls yet'}</span>
      </>
    ) : (
      'Not connected'
    ),
  }

  const rows: ClipPathTile[][] = ROWS.map((row) =>
    row.map((app) => {
      const off = needsAccount(app) && !connected[app]
      const detail = feedDetail[app]
      return {
        id: app,
        label: `${APP_LABEL[app]} · ${off ? 'not connected' : APP_HINT[app]}`,
        icon: APP_ICON[app],
        name: detail ? APP_LABEL[app] : undefined,
        detail,
        muted: Boolean(detail) && off && app !== 'GOOGLE_MAPS',
        onSelect: () => setOpen(app),
      }
    }),
  )

  const serverApp = open ? SERVER_APP[open] : undefined

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-y-auto overscroll-contain pb-10 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <section aria-labelledby="import-title" className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 pt-4">
        <div className="text-center md:text-left">
          <h1 id="import-title" className="text-xl font-semibold tracking-tight">
            Import
          </h1>
          <p className="text-muted-foreground mt-0.5 text-sm">
            The top row keeps bringing leads in by itself. The rest are one-off imports.
          </p>
        </div>
        <ClipPathLinks rows={rows} compact className="rounded-xl" />
      </section>

      {data.batches.length > 0 ? (
        <div className="mx-auto mt-10 w-full max-w-4xl px-4">
          <h2 className="text-muted-foreground mb-2 text-xs font-medium tracking-wide uppercase">Recent imports</h2>
          <ul className="divide-border divide-y rounded-xl border">
            {data.batches.map((batch) => (
              <li key={batch.id} className="flex items-center gap-3 px-3.5 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{batch.label}</div>
                  <div className="text-muted-foreground truncate text-xs">
                    {LEAD_APP_LABEL[batch.app]} · {batch.created} new · {batch.matched} already there · {ago(batch.createdAt)}
                  </div>
                </div>
                <Link
                  href={`/lead/list?batch=import:${batch.id}`}
                  className="text-muted-foreground hover:text-foreground inline-flex flex-none items-center gap-1 text-xs"
                >
                  Open <ArrowUpRight className="size-3.5" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* An app that isn't set up: say so and point at its page in Integrations. */}
      {open && open !== 'GOOGLE_MAPS' && !connected[open] ? <NotConnectedDialog app={open} onClose={() => setOpen(null)} /> : null}

      <N8nDialog
        open={open === 'N8N' && connected.N8N}
        onClose={() => setOpen(null)}
        webhookUrl={data.n8n.webhookUrl}
        search={{ niche: types[0] ?? '', location: search.location }}
        dailyScriptId={search.find.n8nScriptId}
        searchReady={Boolean(types.length && search.location)}
        onSheet={(title, headers, rows) => openSheet('N8N', title, headers, rows)}
      />

      <FathomDialog
        open={open === 'FATHOM' && connected.FATHOM}
        onClose={() => setOpen(null)}
        meetings={data.fathom.meetings}
        lastCallAt={data.fathom.lastCallAt}
      />

      {open === 'GOOGLE_MAPS' ? (
        <MapsPanel
          search={search}
          serperConfigured={data.maps.serperConfigured}
          serperLink={CONNECT_LINK.GOOGLE_MAPS!}
          n8nDaily={n8nDaily}
          recentSearches={data.maps.recentSearches}
          onClose={() => setOpen(null)}
        />
      ) : null}

      <DriveDialog
        open={open === 'GOOGLE_DRIVE'}
        onClose={() => setOpen(null)}
        pending={pending}
        onRead={(link) =>
          startTransition(
            guardAction(async () => {
              const res = await readGoogleDriveLink(link)
              if (!res.ok) {
                toast.error(res.error)
                return
              }
              openSheet('GOOGLE_DRIVE', res.data!.fileName, res.data!.headers, res.data!.rows)
            }),
          )
        }
      />

      <FileDialog
        open={open === 'CSV' || open === 'SELLBIRD'}
        app={open === 'SELLBIRD' ? 'SELLBIRD' : 'CSV'}
        onClose={() => setOpen(null)}
        onFile={(app, name, text) => {
          const parsed = sheetFromCsv(text)
          openSheet(app, name, parsed.headers, parsed.rows)
        }}
      />

      {serverApp && open && connected[open] ? (
        <ServerAppDialog
          kind={serverApp}
          address={data.leadApps[serverApp]}
          lastImportAt={data.lastImportAt[LEAD_APP_INFO[serverApp].importApp] ?? null}
          onClose={() => setOpen(null)}
          onSheet={(title, headers, rows) => openSheet(LEAD_APP_INFO[serverApp].importApp, title, headers, rows, LEAD_APP_MAPPING)}
        />
      ) : null}

      <ImportMappingDialog sheet={sheet} busy={busy} onClose={() => setSheet(null)} onConfirm={importSheet} />
    </div>
  )
}

/* -------------------------------------------------------------------------- */

function FolderDialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
}: {
  open: boolean
  onClose: () => void
  title: string
  description: string
  children?: ReactNode
  footer?: ReactNode
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="cfg-flat max-h-[90dvh] gap-4 overflow-y-auto rounded-none sm:max-w-md">
        <PlainControls>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {children}
          {footer ? <DialogFooter>{footer}</DialogFooter> : null}
        </PlainControls>
      </DialogContent>
    </Dialog>
  )
}

function NotConnectedDialog({ app, onClose }: { app: App; onClose: () => void }) {
  const what = app === 'GOOGLE_MAPS' ? 'Google Maps search runs on your Serper key.' : `${APP_LABEL[app]} isn’t connected yet.`
  return (
    <FolderDialog
      open
      onClose={onClose}
      title={`Connect ${app === 'GOOGLE_MAPS' ? 'Serper' : APP_LABEL[app]} first`}
      description={`${what} Set it up in Integrations, then come back here.`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Not now
          </Button>
          <Button asChild>
            <Link href={CONNECT_LINK[app] ?? '/integrations'}>Open Integrations</Link>
          </Button>
        </>
      }
    />
  )
}

function N8nDialog({
  open,
  onClose,
  webhookUrl,
  search,
  dailyScriptId,
  searchReady,
  onSheet,
}: {
  open: boolean
  onClose: () => void
  webhookUrl: string | null
  /** The Default search, filled into inputs whose names fit (niche, city, …). */
  search: { niche: string; location: string }
  /** The workflow that runs every morning into the Default search batch, if any. */
  dailyScriptId: string | null
  /** The Maps tile has what to look for and where, which a morning run fills in. */
  searchReady: boolean
  onSheet: (title: string, headers: string[], rows: string[][]) => void
}) {
  const [scripts, setScripts] = useState<N8nScript[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const [inputs, setInputs] = useState<Record<string, string>>({})
  const [url, setUrl] = useState(webhookUrl)
  const [copied, setCopied] = useState(false)
  const [loading, startLoading] = useTransition()
  const [running, startRunning] = useTransition()
  const [savingDaily, startSavingDaily] = useTransition()
  const router = useRouter()

  // Read the workflows each time the folder opens, so one added in n8n a minute ago shows up.
  useEffect(() => {
    if (!open) return
    startLoading(
      guardAction(async () => {
        const res = await getN8nScripts()
        if (res.ok) {
          setScripts(res.data!.scripts)
          setError(null)
        } else {
          setScripts(null)
          setError(res.error)
        }
      }),
    )
  }, [open])

  const script = scripts?.find((s) => s.id === chosen) ?? null

  return (
    <FolderDialog
      open={open}
      onClose={onClose}
      title="Run an n8n workflow"
      description="Pick the workflow that finds your leads. It runs in your n8n, and what it returns is matched to lead fields before anything is saved."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={running}
            onClick={() => {
              if (!script) {
                toast.error('Pick a workflow first.')
                return
              }
              const missing = script.inputs.find((name) => !inputs[name]?.trim())
              if (missing) {
                toast.error(`Fill in “${missing}” first.`)
                return
              }
              startRunning(
                guardAction(async () => {
                  const res = await runN8nScriptForLeads(script.id, inputs)
                  if (!res.ok) {
                    toast.error(res.error)
                    return
                  }
                  onSheet(script.name, res.data!.headers, res.data!.rows)
                }),
              )
            }}
          >
            {running ? <Loader2 className="size-4 animate-spin" /> : null}
            {running ? 'Running…' : 'Run and import'}
          </Button>
        </>
      }
    >
      {loading || (!scripts && !error) ? (
        <p className="text-muted-foreground flex items-center gap-2 text-sm">
          <Loader2 className="size-4 animate-spin" /> Reading your workflows…
        </p>
      ) : error ? (
        <p className="text-destructive text-sm">
          {error}{' '}
          <Link href={CONNECT_LINK.N8N!} className="underline">
            Check n8n in Integrations
          </Link>
        </p>
      ) : scripts && scripts.length === 0 ? (
        <p className="text-muted-foreground text-sm">Your n8n has no workflows it can run from here yet.</p>
      ) : (
        <ul className="max-h-64 space-y-1.5 overflow-y-auto" role="radiogroup" aria-label="Workflows">
          {scripts?.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                role="radio"
                aria-checked={chosen === s.id}
                onClick={() => {
                  setChosen(s.id)
                  setInputs((prev) => ({ ...defaultSearchInputs(s.inputs, search), ...prev }))
                }}
                className={cn(
                  'w-full rounded-lg border px-3 py-2 text-left transition-colors',
                  chosen === s.id ? 'border-foreground/50 bg-muted' : 'hover:bg-muted/50',
                )}
              >
                <div className="flex items-center justify-between gap-2 text-sm font-medium">
                  {s.name}
                  {dailyScriptId === s.id ? (
                    <span className="text-muted-foreground font-mono text-[10px] font-normal tracking-wider uppercase">Every morning</span>
                  ) : null}
                </div>
                {s.description ? <div className="text-muted-foreground line-clamp-2 text-xs">{s.description}</div> : null}
              </button>
            </li>
          ))}
        </ul>
      )}

      {script ? (
        <div className="flex items-center justify-between gap-4 border px-3 py-2.5">
          <div className="min-w-0">
            <p className="text-sm font-medium">Run it every morning</p>
            <p className="text-muted-foreground text-xs">
              {searchReady
                ? 'Adds to the Google Maps batch, with the same kind of business and place.'
                : 'Set what to look for on the Google Maps tile first.'}
            </p>
          </div>
          <Switch
            checked={dailyScriptId === script.id}
            disabled={savingDaily || (!searchReady && dailyScriptId !== script.id)}
            aria-label={`Run ${script.name} every morning`}
            onCheckedChange={(on) =>
              startSavingDaily(
                guardAction(async () => {
                  const res = await setDefaultSearchWorkflowAction(on ? script.id : null)
                  if (!res.ok) {
                    toast.error(res.error)
                    return
                  }
                  toast.success(on ? `${script.name} runs every morning` : 'Stopped the morning run')
                  router.refresh()
                }),
              )
            }
          />
        </div>
      ) : null}

      {script?.inputs.length ? (
        <div className="space-y-2">
          {script.inputs.map((name) => (
            <Input
              key={name}
              placeholder={name}
              aria-label={name}
              value={inputs[name] ?? ''}
              onChange={(e) => setInputs((prev) => ({ ...prev, [name]: e.target.value }))}
            />
          ))}
        </div>
      ) : null}

      {/* The other way round: n8n pushes leads in by itself, for long or scheduled workflows. */}
      <div className="text-muted-foreground border-t pt-3 text-xs">
        Long or scheduled workflow? Let n8n send leads here with an HTTP Request node (POST, JSON).{' '}
        <button
          type="button"
          className="text-foreground inline-flex items-center gap-1 font-medium underline"
          onClick={() =>
            startLoading(
              guardAction(async () => {
                let next = url
                if (!next) {
                  const res = await getN8nWebhookUrl()
                  if (!res.ok) {
                    toast.error(res.error)
                    return
                  }
                  next = res.data!.url
                  setUrl(next)
                }
                try {
                  await navigator.clipboard.writeText(next)
                  setCopied(true)
                  window.setTimeout(() => setCopied(false), 1600)
                } catch {
                  toast.info('Copy the address below')
                }
              }),
            )
          }
        >
          {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
          {url ? 'Copy webhook address' : 'Get a webhook address'}
        </button>
        {url ? <code className="bg-muted mt-1.5 block truncate rounded px-2 py-1 font-mono text-[11px]">{url}</code> : null}
      </div>
    </FolderDialog>
  )
}

function FathomDialog({
  open,
  onClose,
  meetings,
  lastCallAt,
}: {
  open: boolean
  onClose: () => void
  meetings: number
  lastCallAt: string | null
}) {
  const router = useRouter()
  const [days, setDays] = useState<number>(30)
  const [pending, startTransition] = useTransition()

  return (
    <FolderDialog
      open={open}
      onClose={onClose}
      title="Import Fathom calls"
      description={`New calls already come in by themselves. Bring in older ones here. You have ${meetings} ${
        meetings === 1 ? 'call' : 'calls'
      }${lastCallAt ? `, the last ${ago(lastCallAt)}` : ''}.`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={pending}
            onClick={() =>
              startTransition(
                guardAction(async () => {
                  const res = await syncRecentFathomMeetings({ days })
                  if (!res.ok) {
                    toast.error(res.error)
                    return
                  }
                  const count = res.data?.count ?? 0
                  toast.success(count === 0 ? 'No calls in that range' : `${count} ${count === 1 ? 'call' : 'calls'} brought in`, {
                    description: res.data?.capped ? 'That’s the 50 most recent. Pick a shorter range for the rest.' : undefined,
                  })
                  onClose()
                  router.refresh()
                }),
              )
            }
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : null}
            {pending ? 'Importing…' : 'Import calls'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="How far back">
        {FATHOM_RANGES.map((range) => (
          <button
            key={range.days}
            type="button"
            role="radio"
            aria-checked={days === range.days}
            onClick={() => setDays(range.days)}
            className={cn(
              'rounded-lg border px-2 py-2.5 text-sm transition-colors',
              days === range.days ? 'border-foreground/50 bg-muted font-medium' : 'hover:bg-muted/50',
            )}
          >
            {range.label}
          </button>
        ))}
      </div>
    </FolderDialog>
  )
}

function DriveDialog({
  open,
  onClose,
  pending,
  onRead,
}: {
  open: boolean
  onClose: () => void
  pending: boolean
  onRead: (link: string) => void
}) {
  const [link, setLink] = useState('')
  return (
    <FolderDialog
      open={open}
      onClose={onClose}
      title="Import from Google Drive"
      description="Paste the link to a Google Sheet or a CSV in Drive. Share it as “Anyone with the link can view” first."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={pending}
            onClick={() => {
              if (!link.trim()) {
                toast.error('Paste the link first.')
                return
              }
              onRead(link.trim())
            }}
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : null}
            {pending ? 'Reading…' : 'Read file'}
          </Button>
        </>
      }
    >
      <Input
        value={link}
        onChange={(e) => setLink(e.target.value)}
        placeholder="https://docs.google.com/spreadsheets/d/…"
        aria-label="Google Drive link"
        autoComplete="off"
      />
    </FolderDialog>
  )
}

function FileDialog({
  open,
  app,
  onClose,
  onFile,
}: {
  open: boolean
  app: 'CSV' | 'SELLBIRD'
  onClose: () => void
  onFile: (app: 'CSV' | 'SELLBIRD', name: string, text: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  async function take(file: File | undefined) {
    if (!file) return
    if (/\.(xlsx?|numbers)$/i.test(file.name)) {
      toast.error('Save the sheet as CSV first, then pick that file.')
      return
    }
    onFile(app, file.name, await file.text())
  }

  return (
    <FolderDialog
      open={open}
      onClose={onClose}
      title={app === 'SELLBIRD' ? 'Import a Sellbird export' : 'Import a CSV'}
      description={
        app === 'SELLBIRD'
          ? 'Run sellbird export, then pick the CSV it writes. Verified emails come in with each lead.'
          : 'Any CSV with a header row: HubSpot, Apollo, a spreadsheet you saved as CSV.'
      }
    >
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          void take(e.dataTransfer.files?.[0])
        }}
        className={cn(
          'flex w-full flex-col items-center gap-2 rounded-xl border border-dashed px-4 py-8 text-sm transition-colors',
          dragging ? 'border-foreground/50 bg-muted' : 'hover:bg-muted/50',
        )}
      >
        <FileUp className="text-muted-foreground size-5" />
        <span className="font-medium">Choose a file</span>
        <span className="text-muted-foreground text-xs">or drop it here · .csv</span>
      </button>
      <input
        ref={input}
        type="file"
        accept=".csv,.tsv,.txt,text/csv"
        className="hidden"
        onChange={(e) => {
          void take(e.target.files?.[0])
          e.target.value = ''
        }}
      />
    </FolderDialog>
  )
}

/** Twenty, listmonk or Mautic: read every contact from the creator's own app, then match columns. */
function ServerAppDialog({
  kind,
  address,
  lastImportAt,
  onClose,
  onSheet,
}: {
  kind: LeadAppKind
  address: string | null
  lastImportAt: string | null
  onClose: () => void
  onSheet: (title: string, headers: string[], rows: string[][]) => void
}) {
  const info = LEAD_APP_INFO[kind]
  const [reading, startReading] = useTransition()

  return (
    <FolderDialog
      open
      onClose={onClose}
      title={`Import from ${info.label}`}
      description={`${info.imports} People already in your leads are updated, not added twice.`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={reading}
            onClick={() =>
              startReading(
                guardAction(async () => {
                  const res = await readLeadAppForImport(kind)
                  if (!res.ok) {
                    toast.error(res.error)
                    return
                  }
                  if (res.data.rows.length === 0) {
                    toast.info(`No contacts in ${info.label} yet`)
                    return
                  }
                  if (res.data.capped) {
                    toast.info(`Read the first ${res.data.rows.length.toLocaleString('en-US')} contacts`, {
                      description: res.data.total ? `${info.label} has ${res.data.total.toLocaleString('en-US')}. Import again later for the rest.` : undefined,
                    })
                  }
                  onSheet(res.data.label, res.data.headers, res.data.rows)
                }),
              )
            }
          >
            {reading ? <Loader2 className="size-4 animate-spin" /> : null}
            {reading ? `Reading ${info.label}…` : 'Read contacts'}
          </Button>
        </>
      }
    >
      <div className="text-muted-foreground space-y-1 text-xs">
        {address ? (
          <p className="truncate">
            From <span className="text-foreground font-mono">{address}</span>
          </p>
        ) : null}
        {lastImportAt ? <p>Last imported {ago(lastImportAt)}.</p> : null}
        <p>
          Wrong address or key?{' '}
          <Link href={CONNECT_LINK[kind.toUpperCase() as App] ?? '/integrations'} className="text-foreground underline underline-offset-4">
            Change it in Integrations
          </Link>
        </p>
      </div>
    </FolderDialog>
  )
}
