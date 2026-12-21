'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Copy, Hand, ListOrdered, MessageCircle, NotebookPen, Tag, UserRoundPlus, X } from 'lucide-react'
import type { AssistantSummary } from '@/actions/assistants'
import { saveAssistantBehaviour } from '@/actions/assistants'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ServiceStudio } from '@/components/services/studio/ServiceStudio'
import { ChoiceCards, Field, StudioSection, ToggleRow } from '@/components/services/studio/StudioPrimitives'
import { guardAction } from '@/lib/clientActionErrors'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import {
  CUSTOM_REQUESTS_HEADING,
  DEFAULT_WHATSAPP_BEHAVIOUR,
  HAND_OFF_REASONS,
  OPENING_OPTION_CHARS,
  OPENING_OPTION_MAX,
  SALES_MODES,
  describeWhatsAppBehaviour,
  type HandOffReason,
  type WhatsAppBehaviour as Behaviour,
} from '@/lib/whatsapp/behaviour'

export const WHATSAPP_CLI_COMMAND = 'npx @sts-ai/cli init --whatsapp'

/** The custom-request questions written in the prompt, or ''. */
export function customRequestsIn(prompt: string): string {
  const start = prompt.indexOf(CUSTOM_REQUESTS_HEADING)
  if (start < 0) return ''
  const rest = prompt.slice(start + CUSTOM_REQUESTS_HEADING.length)
  const end = rest.search(/\n## /)
  return (end < 0 ? rest : rest.slice(0, end))
    .split('\n')
    .filter((line) => line.trim() && !/^(When someone wants|Then repeat it back)/.test(line.trim()))
    .join('\n')
    .trim()
}

/** Editable list of the first reply's numbered options (Enter adds one). */
export function OpeningOptions({
  value,
  onChange,
  inputClassName,
  chipClassName,
}: {
  value: string[]
  onChange: (next: string[]) => void
  inputClassName?: string
  chipClassName?: string
}) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const clean = draft.replace(/\s+/g, ' ').trim().slice(0, OPENING_OPTION_CHARS)
    if (!clean || value.length >= OPENING_OPTION_MAX || value.includes(clean)) return
    onChange([...value, clean])
    setDraft('')
  }
  return (
    <div className="flex flex-col gap-2">
      {value.length ? (
        <ol className="flex flex-col gap-1.5">
          {value.map((option, index) => (
            <li key={option} className={cn('flex items-center gap-2 border border-border px-3 py-1.5 text-sm', chipClassName)}>
              <span className="font-mono text-xs opacity-60">{index + 1}.</span>
              <span className="min-w-0 flex-1 truncate">{option}</span>
              <button
                type="button"
                aria-label={`Remove ${option}`}
                onClick={() => onChange(value.filter((item) => item !== option))}
                className="opacity-60 transition-opacity hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ol>
      ) : null}
      {value.length < OPENING_OPTION_MAX ? (
        <div className="flex gap-2">
          <Input
            value={draft}
            maxLength={OPENING_OPTION_CHARS}
            placeholder={value.length ? 'Another option' : 'e.g. See prices'}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                add()
              }
            }}
            className={inputClassName}
          />
          <Button type="button" variant="outline" onClick={add} disabled={!draft.trim()}>
            Add
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function CopyLine({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        })
      }}
      className="flex w-full items-center gap-2 border border-border bg-muted/30 px-3 py-2 text-left font-mono text-xs transition-colors hover:bg-muted/60"
    >
      <span className="min-w-0 flex-1 truncate">{text}</span>
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden /> : <Copy className="h-3.5 w-3.5 opacity-60" aria-hidden />}
      <span className="sr-only">{copied ? 'Copied' : 'Copy'}</span>
    </button>
  )
}

/**
 * AI Agents → WhatsApp → Behaviour: what the WhatsApp assistant does besides answering. How it
 * sounds and what it knows stay in its prompt and the Brain; custom-request questions live in the
 * prompt too (written here, or by the CLI).
 */
export function WhatsAppBehaviourEditor({
  assistant,
  live,
  pending,
  onUse,
  onEditPrompt,
}: {
  assistant: AssistantSummary
  live: boolean
  pending: boolean
  onUse: () => void
  onEditPrompt: () => void
}) {
  const router = useRouter()
  const saved = assistant.whatsapp ?? DEFAULT_WHATSAPP_BEHAVIOUR
  const [behaviour, setBehaviour] = useState<Behaviour>(saved)
  const [saving, startSaving] = useTransition()
  const dirty = JSON.stringify(behaviour) !== JSON.stringify(saved)
  const words = describeWhatsAppBehaviour(behaviour)
  const custom = customRequestsIn(assistant.systemPrompt)
  const patch = (next: Partial<Behaviour>) => setBehaviour((current) => ({ ...current, ...next }))
  const toggleHandOff = (reason: HandOffReason) =>
    patch({ handOff: behaviour.handOff.includes(reason) ? behaviour.handOff.filter((item) => item !== reason) : [...behaviour.handOff, reason] })

  const save = () =>
    startSaving(
      guardAction(async () => {
        const result = await saveAssistantBehaviour(assistant.id, 'whatsapp', behaviour)
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        toast.success('WhatsApp behaviour saved')
        router.refresh()
      }),
    )

  return (
    <ServiceStudio
      name={`${assistant.name} · WhatsApp`}
      icon={MessageCircle}
      tagline="How it opens, sells, collects leads and hands chats to you. Replying from your phone always takes a chat over."
      status={{ live, label: live ? 'Answering WhatsApp' : 'Not in use' }}
      dirty={dirty}
      saving={saving}
      onSave={save}
      extraActions={
        live ? null : (
          <Button size="sm" variant="default" className="h-8 rounded-full" disabled={pending} onClick={onUse}>
            Use for WhatsApp
          </Button>
        )
      }
    >
      <StudioSection
        id="opening"
        icon={ListOrdered}
        title="First reply"
        description="A new number gets a real hello by name and a short numbered list to pick from, never just “How can I help?”."
        summary={[{ label: 'options', value: words.opening }]}
      >
        <Field
          label="Options to offer"
          hint={
            behaviour.openingOptions.length
              ? 'They can reply with a number. Up to 4.'
              : 'Leave empty and the AI picks 3 from what you sell (your Brain), plus “Something else”.'
          }
          counter={`${behaviour.openingOptions.length}/${OPENING_OPTION_MAX}`}
        >
          <OpeningOptions value={behaviour.openingOptions} onChange={(openingOptions) => patch({ openingOptions })} />
        </Field>
      </StudioSection>

      <StudioSection
        id="sales"
        icon={Tag}
        accent="amber"
        title="Talk about sales?"
        description="Whether the AI may share prices and deals, or leaves that to you."
        summary={[{ label: 'sales', value: words.sales }]}
      >
        <ChoiceCards ariaLabel="Sales" columns={3} value={behaviour.sales} options={SALES_MODES} onChange={(sales) => patch({ sales })} />
      </StudioSection>

      <StudioSection
        id="leads"
        icon={UserRoundPlus}
        accent="emerald"
        title="Leads"
        description="Every new number becomes a lead (Lead → List). Research waits for you on Lead → Automation; after you approve, the AI knows who it is talking to."
        summary={[
          { label: 'lead', value: 'every number' },
          { label: 'asks', value: behaviour.askDetails ? 'company or email' : 'nothing' },
          { label: 'research', value: 'after you approve' },
        ]}
      >
        <ToggleRow
          label="Ask for their company or email"
          hint="Once, after it has helped them, never in the first reply. Returning customers are welcomed back by name."
          checked={behaviour.askDetails}
          onChange={(askDetails) => patch({ askDetails })}
        />
      </StudioSection>

      <StudioSection
        id="handoff"
        icon={Hand}
        accent="rose"
        title="Hand to me when"
        description="The AI says someone will reply, the chat becomes yours, and you get a Needs-you alert (and Telegram). It answers again when you tap Hand back to Chat AI in Messages."
        summary={[{ label: 'rules', value: words.handOff }]}
      >
        <div className="grid gap-2 sm:grid-cols-2">
          {HAND_OFF_REASONS.map((reason) => {
            const on = behaviour.handOff.includes(reason.id)
            return (
              <button
                key={reason.id}
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => toggleHandOff(reason.id)}
                className={cn(
                  'flex items-center gap-2.5 border px-3 py-2.5 text-left text-sm transition-colors',
                  on ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/50',
                )}
              >
                <span className={cn('grid h-4 w-4 shrink-0 place-items-center border', on ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/50')}>
                  {on ? <Check className="h-3 w-3" aria-hidden /> : null}
                </span>
                {reason.label}
              </button>
            )
          })}
        </div>
        {behaviour.sales !== 'sell' ? (
          <p className="text-xs text-muted-foreground">
            {behaviour.sales === 'never' ? 'Price questions are always handed to you.' : 'When they want to buy, it hands the chat to you.'}
          </p>
        ) : null}
      </StudioSection>

      <StudioSection
        id="custom"
        icon={NotebookPen}
        accent="sky"
        title="Custom requests"
        description="What to collect when someone wants something made for them. It lives in the prompt, under Custom requests."
        summary={[{ label: 'questions', value: custom ? `${custom.split('\n').length} lines` : 'none yet' }]}
        action={
          <Button size="sm" variant="outline" onClick={onEditPrompt}>
            Edit in prompt
          </Button>
        }
      >
        {custom ? (
          <pre className="whitespace-pre-wrap border border-border bg-muted/20 px-3 py-2 font-sans text-sm">{custom}</pre>
        ) : (
          <p className="text-sm text-muted-foreground">None yet. Add them in the prompt, or let your agent ask you:</p>
        )}
        <CopyLine text={WHATSAPP_CLI_COMMAND} />
      </StudioSection>
    </ServiceStudio>
  )
}
