'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import { toast } from '@/lib/toast'
import { listWhatsAppTemplatesAction } from '@/actions/messages'
import { saveWhatsAppProjectTemplates } from '@/actions/whatsapp'
import type { WhatsAppTemplate } from '@/lib/whatsapp/kapso'
import { guardAction } from '@/lib/clientActionErrors'
import { LandingField, landingButton, landingFieldClass } from './IntegrationLanding'

/**
 * Which approved templates go to people who sign up for a project with WhatsApp: a greeting at
 * once, and a reminder a day and an hour before. Their replies are answered by the project's AI.
 * Sits inside the WhatsApp page's "Project sign-ups" card, which carries the title.
 */
export function WhatsAppProjectTemplates({ greeting, reminder }: { greeting: string | null; reminder: string | null }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [templates, setTemplates] = useState<WhatsAppTemplate[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [picked, setPicked] = useState({ greeting: greeting ?? '', reminder: reminder ?? '' })

  useEffect(() => {
    let live = true
    listWhatsAppTemplatesAction()
      .then((result) => {
        if (!live) return
        if (result.ok) setTemplates(result.data)
        else setLoadError(result.error)
      })
      .catch(() => live && setLoadError('Could not load your templates. Reload to try again.'))
    return () => {
      live = false
    }
  }, [])

  const save = () =>
    startTransition(
      guardAction(async () => {
        const result = await saveWhatsAppProjectTemplates(picked)
        if (result.ok) {
          toast.success(result.message ?? 'Saved')
          router.refresh()
        } else toast.error(result.error)
      }),
    )

  const preview = (value: string) => templates?.find((t) => `${t.name}|${t.language}` === value)?.body ?? null

  const field = (key: 'greeting' | 'reminder', label: string, hint: string) => (
    <LandingField label={label} htmlFor={`wa-${key}`}>
      <select
        id={`wa-${key}`}
        className={`${landingFieldClass} disabled:opacity-50`}
        value={picked[key]}
        disabled={!templates}
        onChange={(event) => setPicked((current) => ({ ...current, [key]: event.target.value }))}
      >
        <option value="">None</option>
        {/* A saved template that is no longer approved stays visible until changed. */}
        {picked[key] && templates && !preview(picked[key]) ? <option value={picked[key]}>{picked[key].replace('|', ' · ')} (not approved)</option> : null}
        {(templates ?? []).map((t) => (
          <option key={`${t.name}|${t.language}`} value={`${t.name}|${t.language}`}>
            {t.name} · {t.language}
          </option>
        ))}
      </select>
      {preview(picked[key]) ? (
        <p className="max-w-md rounded-md bg-[#0d0d0f] px-3 py-2 text-xs whitespace-pre-wrap text-zinc-400">{preview(picked[key])}</p>
      ) : (
        <p className="max-w-md text-xs text-zinc-500">{hint}</p>
      )}
    </LandingField>
  )

  return (
    <div className="space-y-4">
      {loadError ? <p className="text-sm text-rose-400">{loadError}</p> : null}
      {!templates && !loadError ? <p className="text-xs text-zinc-500">Loading your approved templates…</p> : null}
      {templates && templates.length === 0 ? (
        <p className="max-w-md text-xs text-zinc-500">No approved templates yet. Create one in Kapso (or Meta&apos;s WhatsApp Manager) and wait for approval.</p>
      ) : null}
      {field('greeting', 'Greeting', 'Blanks are filled with their first name, then the project name.')}
      {field('reminder', 'Reminder (a day and an hour before)', 'Blanks are filled with their first name, the project, the time and the join link.')}
      <button type="button" className={landingButton.primary} onClick={save} disabled={pending || !templates}>
        Save
      </button>
    </div>
  )
}
