'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { setupLinksFor } from '@/lib/integrations/setupLinks'
import { useRouter } from 'next/navigation'
import { Activity, KeyRound, Link2, Trash2 } from 'lucide-react'
import { toast } from '@/lib/toast'
import { NEW_PARTNER_CHAT, openMessages } from '@/components/messages/openMessages'
import type { FeatureCard, PromptTab, PromptTabId } from '@/components/ui/dev-tool-landing-page'
import {
  createInboundConnector,
  deleteInboundConnector,
  toggleInboundConnector,
} from '@/actions/inboundConnectors'
import { getPartnerIntegrationGuide } from '@/lib/partners/integrationGuides'
import { PARTNER_SLASH_COMMANDS } from '@/lib/partners/slashCommands'
import {
  buildIntegrationAiPrompts,
  type IntegrationPromptStage,
} from '@/lib/partners/integrationPrompts'
import { guardAction } from '@/lib/clientActionErrors'
import {
  IntegrationLanding,
  landingButton,
  landingFieldClass,
  landingHeaderAction,
  textToDemoLines,
  useAppOrigin,
} from './IntegrationLanding'

type ConnectorRow = {
  id: string
  kind: string
  label: string
  mcpUrl: string
  authType: string
  enabled: boolean
}

type Props = {
  kind: string
  workspaceId: string | null
  workspaceName: string | null
  publishProfileId: string | null
  connector: ConnectorRow | null
}

const PROMPT_TABS: Array<{
  id: PromptTabId
  label: string
  fileName: (stage: IntegrationPromptStage) => string
}> = [
  { id: 'cursor', label: 'Cursor', fileName: (stage) => `${stage}-cursor.md` },
  { id: 'claude', label: 'Claude', fileName: (stage) => `${stage}-claude.md` },
  { id: 'cli', label: 'CLI', fileName: (stage) => (stage === 'install' ? 'install.sh' : `${stage}.sh`) },
  { id: 'universal', label: 'Universal', fileName: (stage) => `${stage}-universal.md` },
]

const fieldClassName = `mt-5 ${landingFieldClass}`

export function PartnerIntegrationPage({
  kind,
  workspaceId,
  workspaceName,
  publishProfileId,
  connector,
}: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const guide = getPartnerIntegrationGuide(kind)
  const [label, setLabel] = useState(connector?.label || guide.label)
  const [mcpUrl, setMcpUrl] = useState(connector?.mcpUrl || guide.defaultUrl)
  const [authSecret, setAuthSecret] = useState('')

  const appBaseUrl = useAppOrigin()

  const prompts = useMemo(() => {
    return buildIntegrationAiPrompts({
      kind: guide.kind,
      label: label || guide.label,
      workspaceId,
      workspaceName,
      publishProfileId,
      mcpUrl: mcpUrl || guide.defaultUrl,
      appBaseUrl,
      connected: Boolean(connector),
    })
  }, [
    appBaseUrl,
    connector,
    guide.defaultUrl,
    guide.kind,
    guide.label,
    label,
    mcpUrl,
    publishProfileId,
    workspaceId,
    workspaceName,
  ])

  const promptTabsByStep = useMemo(() => {
    const tabsFor = (stage: IntegrationPromptStage): PromptTab[] =>
      PROMPT_TABS.map((tab) => ({
        id: tab.id,
        label: tab.label,
        fileName: tab.fileName(stage),
        copyValue: prompts[stage][tab.id],
        lines: textToDemoLines(prompts[stage][tab.id]),
      }))

    return {
      1: tabsFor('install'),
      2: tabsFor('connect'),
      3: tabsFor('test'),
    }
  }, [prompts])

  const handleCreate = () => {
    if (!workspaceId) {
      toast.error('Set up your business in Services first, then connect this partner.')
      return
    }
    startTransition(guardAction(async () => {
      const result = await createInboundConnector({
        tenantId: workspaceId,
        kind: guide.kind,
        label: label || guide.label,
        mcpUrl,
        authType: authSecret ? 'bearer' : 'none',
        authSecret: authSecret || undefined,
      })
      if (!result.success) {
        toast.error(result.error || 'Failed to connect')
        return
      }
      toast.success(`${guide.label} connected`)
      router.refresh()
    }))
  }

  const handleToggle = (enabled: boolean) => {
    if (!connector) return
    startTransition(guardAction(async () => {
      await toggleInboundConnector(connector.id, enabled)
      router.refresh()
    }))
  }

  const handleDelete = () => {
    if (!connector) return
    if (!confirm(`Remove ${connector.label}?`)) return
    startTransition(guardAction(async () => {
      const result = await deleteInboundConnector(connector.id)
      if (!result.success) {
        toast.error(result.error || 'Failed to remove')
        return
      }
      toast.success('Connector removed')
      router.refresh()
    }))
  }

  const features: FeatureCard[] = [
    {
      id: 'url',
      title: 'App / MCP URL',
      description: guide.constraintsBody,
      icon: Link2,
      accent: 'text-emerald-400',
      glow: 'group-hover:shadow-[0_0_30px_-5px_rgba(52,211,153,0.15)]',
      proof: {
        label: 'Expected endpoint',
        lines: [
          { text: `kind: ${guide.kind}`, dim: true },
          { text: mcpUrl || guide.defaultUrl, dim: false },
          { text: connector ? 'status: connected' : 'status: not connected', dim: true },
        ],
      },
      extra: connector ? null : (
        <input
          className={fieldClassName}
          value={mcpUrl}
          onChange={(event) => setMcpUrl(event.target.value)}
          placeholder={guide.defaultUrl}
        />
      ),
    },
    {
      id: 'auth',
      title: 'API token / secret',
      description: `Paste ${guide.authHint}. STS stores it on the connector. Never put secrets in the copied Cursor/Claude prompt.`,
      icon: KeyRound,
      accent: 'text-amber-400',
      glow: 'group-hover:shadow-[0_0_30px_-5px_rgba(251,191,36,0.15)]',
      proof: {
        label: 'Auth contract',
        lines: [
          { text: `header: Authorization: Bearer`, dim: true },
          { text: guide.authHint, dim: false },
          { text: connector?.authType ? `mode: ${connector.authType}` : 'mode: none until pasted', dim: true },
        ],
      },
      extra: connector ? (
        <p className="mt-5 text-xs text-zinc-500">Secret is already stored on this connector.</p>
      ) : (
        <input
          className={fieldClassName}
          type="password"
          value={authSecret}
          onChange={(event) => setAuthSecret(event.target.value)}
          placeholder={guide.authHint}
        />
      ),
    },
    {
      id: 'connect',
      title: connector ? 'Connection live' : 'Connect this workspace',
      description: connector
        ? `${guide.label} is attached to this Messages room. Chat with /${guide.kind}.`
        : `Paste URL + ${guide.authHint} in this section, then Connect. If ${guide.label} is not running yet, copy a prompt from the preview first.`,
      icon: Activity,
      accent: 'text-rose-400',
      glow: 'group-hover:shadow-[0_0_30px_-5px_rgba(251,113,133,0.15)]',
      proof: {
        label: 'Chat commands',
        lines: [
          { text: `/${guide.kind}`, dim: false },
          // Its alias from the slash command list (e.g. /erp, /seo, /instagram), when it has one.
          ...PARTNER_SLASH_COMMANDS.filter((command) => command.serviceKind === guide.kind && command.prefix !== `/${guide.kind}`)
            .slice(0, 1)
            .map((command) => ({ text: command.prefix, dim: true })),
          { text: workspaceId ? `workspace: ${workspaceName}` : 'workspace: set up Services first', dim: true },
        ],
      },
      extra: connector ? (
        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={isPending}
            onClick={() => handleToggle(!connector.enabled)}
            className={landingButton.secondary}
          >
            {connector.enabled ? 'Disable' : 'Enable'}
          </button>
          <button
            type="button"
            disabled={isPending}
            onClick={handleDelete}
            className={landingButton.danger}
          >
            <span className="inline-flex items-center gap-1">
              <Trash2 className="h-3 w-3" />
              Remove
            </span>
          </button>
          <button
            type="button"
            onClick={() => openMessages(NEW_PARTNER_CHAT)}
            className={landingButton.light}
          >
            Open assistant
          </button>
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          <input
            className={fieldClassName}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder={guide.label}
          />
          <button
            type="button"
            disabled={isPending || !mcpUrl.trim()}
            onClick={handleCreate}
            className={landingButton.primary}
          >
            {isPending ? 'Connecting…' : `Connect ${guide.label}`}
          </button>
          {!workspaceId ? (
            <p className="text-xs text-zinc-500">
              Create a room in{' '}
              <Link href="/services" className="text-zinc-200 underline">
                Messages
              </Link>{' '}
              first.
            </p>
          ) : null}
        </div>
      ),
    },
  ]

  return (
    <IntegrationLanding
      label={guide.label}
      backLabel="All partners"
      headerAction={
        <button type="button" onClick={() => openMessages(NEW_PARTNER_CHAT)} className={landingHeaderAction}>
          Assistant
        </button>
      }
      badge={`${guide.label} integration`}
      heroDescription={guide.zeroConfigBody}
      explanations={{
        1: guide.walkthrough.install,
        2: guide.walkthrough.connect,
        3: guide.walkthrough.test,
      }}
      promptTabsByStep={promptTabsByStep}
      featuresDescription={guide.constraintsBody}
      features={features}
      setup={setupLinksFor(guide.kind)}
    />
  )
}
