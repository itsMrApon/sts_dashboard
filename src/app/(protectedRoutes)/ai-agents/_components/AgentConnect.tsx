'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import type { AssistantSummary } from '@/actions/assistants'
import { ASSISTANT_SERVICE_META, type AssistantService } from '@/lib/agents/assistantServices'
import { cn } from '@/lib/utils'
import { STS_CLI_INSTALL_COMMAND } from '@/lib/social/library/buildPrompt'

/** Where the creator works on an assistant besides this page: their AI agent, or the terminal. */
export const CONNECT_CLIENTS = [
  { id: 'claude', label: 'Claude Code', hint: 'MCP in your terminal or IDE' },
  {
    id: 'antigravity',
    label: 'Antigravity',
    hint: 'MCP in the Antigravity agent',
  },
  { id: 'terminal', label: 'Terminal', hint: 'Step by step, no AI agent' },
] as const

export type ConnectClient = (typeof CONNECT_CLIENTS)[number]['id']

export function isConnectClient(value: string | undefined): value is ConnectClient {
  return CONNECT_CLIENTS.some((client) => client.id === value)
}

type Step = {
  label: string
  note?: string
  code: string
  kind: 'command' | 'prompt'
}

/** What the agent is asked to do for this assistant's job, in the creator's words. */
function agentAsk(assistant: AssistantSummary, service: AssistantService): string {
  const name = `"${assistant.name}"`
  if (service === 'tour') {
    return [
      `Set up my website tour with my sts-ai Tour assistant ${name}.`,
      'Ask me my website addresses (there can be more than one) and whether to read the sections from my running dev server or from my GitHub repo.',
      'Tag each section of the pages I pick with data-sts-step="<name>" in my code, then build each page with build_tour_page and show me what the guide says at every section.',
    ].join(' ')
  }
  if (service === 'form') {
    return `Read my sts-ai business brain, then rewrite the questions of my ${name} form assistant with set_form_questions and its prompt with update_assistant. Show me both before you send them.`
  }
  const job = service === 'project' && assistant.project ? `project "${assistant.project.title}"` : ASSISTANT_SERVICE_META[service].label
  return `Read my sts-ai business brain, then improve the prompt and first message of my ${name} assistant (${job}) with update_assistant. Keep Bangla exactly as written. Show me the new prompt before you send it.`
}

function stepsFor(client: ConnectClient, assistant: AssistantSummary, service: AssistantService): Step[] {
  if (client === 'terminal') {
    const steps: Step[] = [
      {
        label: 'Connect this computer',
        note: 'Run it in your website folder and pick "This website only". It opens sts-ai once to approve.',
        code: STS_CLI_INSTALL_COMMAND,
        kind: 'command',
      },
    ]
    if (service === 'tour') {
      steps.push({
        label: 'Build the tour',
        note: 'Asks your website addresses, then reads the sections from your dev server or your GitHub repo.',
        code: 'npx @sts-ai/cli website',
        kind: 'command',
      })
    }
    steps.push({
      label: 'Edit this assistant',
      note: 'Prompt, first message and language, in your editor.',
      code: `npx @sts-ai/cli assistant ${assistant.id}`,
      kind: 'command',
    })
    return steps
  }
  const agent = client === 'claude' ? 'Claude Code' : 'Antigravity'
  return [
    {
      label: `Connect ${agent}`,
      note: `Once per computer. Run it in your website folder, pick ${agent}, then restart ${agent}.`,
      code: STS_CLI_INSTALL_COMMAND,
      kind: 'command',
    },
    {
      label: `Ask ${agent}`,
      code: agentAsk(assistant, service),
      kind: 'prompt',
    },
  ]
}

function CopyBlock({ step, index }: { step: Step; index: number }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(step.code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1400)
    } catch {
      setCopied(false)
    }
  }
  return (
    <li className="border-b border-border last:border-b-0">
      <div className="flex items-baseline gap-3 px-4 pt-3">
        <span className="font-mono text-[10px] tabular-nums text-muted-foreground">{String(index + 1).padStart(2, '0')}</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{step.label}</p>
          {step.note ? <p className="text-xs text-muted-foreground">{step.note}</p> : null}
        </div>
      </div>
      <div className="flex items-start gap-2 px-4 pb-3 pl-11 pt-2">
        <code
          className={cn(
            'min-w-0 flex-1 whitespace-pre-wrap break-words border border-border bg-muted/30 px-3 py-2 text-[12.5px] leading-relaxed',
            step.kind === 'command' ? 'font-mono' : 'font-sans',
          )}
        >
          {step.kind === 'command' ? <span className="select-none text-muted-foreground">$ </span> : null}
          {step.code}
        </code>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={`Copy ${step.label.toLowerCase()}`}
          className="grid h-8 w-8 shrink-0 place-items-center border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </div>
    </li>
  )
}

/** The Connect drawer: the commands and the words to give Claude Code, Antigravity or the terminal. */
export function AgentConnect({
  client,
  assistant,
  service,
}: {
  client: ConnectClient
  assistant: AssistantSummary
  service: AssistantService
}) {
  const steps = stepsFor(client, assistant, service)
  const meta = CONNECT_CLIENTS.find((item) => item.id === client)!
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {client === 'terminal'
          ? `Set up ${assistant.name} from your terminal. Each command asks before it changes anything.`
          : `${meta.label} gets your business brain and this assistant as tools. It shows you every change; services wait for your OK in Notifications.`}
      </p>
      <ol className="border border-border">
        {steps.map((step, index) => (
          <CopyBlock key={step.label} step={step} index={index} />
        ))}
      </ol>
      <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
        {ASSISTANT_SERVICE_META[service].label} · {assistant.name}
      </p>
    </div>
  )
}
