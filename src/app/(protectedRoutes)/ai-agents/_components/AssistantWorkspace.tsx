'use client'

import { useCallback, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Check, Loader2, PanelLeftOpen, Pencil } from 'lucide-react'
import { toast } from '@/lib/toast'
import { deleteAssistant, linkAssistantToService, renameAssistant, type AssistantSummary } from '@/actions/assistants'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { PlainControls } from '@/components/sakuga/SakugaScope'
import { Input } from '@/components/ui/input'
import { ASSISTANT_SERVICE_META, type AssistantService, type SlotService } from '@/lib/agents/assistantServices'
import { guardAction } from '@/lib/clientActionErrors'
import type { ChatServiceConfig, FormServiceConfig, SpeakServiceConfig } from '@/lib/services/types'
import { cn } from '@/lib/utils'
import { ChatConfigurator } from '../../services/chat/_components/ChatConfigurator'
import { FormConfigurator } from '../../services/form/_components/FormConfigurator'
import { SpeakConfigurator } from '../../services/speak/_components/SpeakConfigurator'
import { TourPages, type TourView } from './TourPages'
import { AssistantPromptCard } from './AssistantPromptCard'
import { AgentConnect, isConnectClient } from './AgentConnect'
import { AssistantRail } from './AssistantRail'
import { ConfigDrawer, ConfigStack, parseConfigKey, type ConfigTarget } from './AssistantConfig'
import { AssistantWorkflow, servicesFor, type EngineSummary } from './AssistantWorkflow'
import { NewAssistantWizard } from './NewAssistantWizard'
import { WhatsAppBehaviourEditor } from './WhatsAppBehaviour'

export type AssistantBehaviour = { chat: ChatServiceConfig; voice: SpeakServiceConfig; form: FormServiceConfig }

type Props = {
  roomName: string
  businessName: string
  assistants: AssistantSummary[]
  selected: AssistantSummary | null
  behaviour: AssistantBehaviour | null
  /** Set when the open assistant runs the website tour. */
  tour: TourView | null
  tourAssistantId: string | null
  /** The connected website's address (the Tour assistant's first page). */
  websiteUrl: string | null
  /** A tour page was asked for (?page=): open the tour editor on it. */
  openTour?: boolean
  /** The new-assistant steps are open: for this service, or 'pick' to choose one first. */
  newService: SlotService | 'pick' | null
  /** The shared AI engine (model + voice), shown in the header. */
  engine: EngineSummary
  voiceLabel: string
  voiceSpeaksBangla: boolean
  ownerEmail: string
  emailReady: boolean
  /** Rail state saved in a cookie, read on the server. */
  railCollapsed: boolean
  /**
   * The open assistant was picked by default (no ?assistant). Phones then show the list first:
   * opening straight into one assistant hid the others, so it looked like only one existed.
   */
  autoSelected?: boolean
}

export function AssistantWorkspace(props: Props) {
  const { assistants, selected, newService } = props
  const router = useRouter()
  const [promptDirty, setPromptDirty] = useState(false)
  const onDirtyChange = useCallback((dirty: boolean) => setPromptDirty(dirty), [])
  const [toDelete, setToDelete] = useState<AssistantSummary | null>(null)
  const [deleting, startDeleting] = useTransition()

  const go = (href: string) => {
    if (promptDirty && !window.confirm('You have unsaved changes to this prompt. Leave without saving?')) return
    router.push(href)
  }
  // The steps open over the page; closing them keeps the assistant that was open.
  const here = selected ? `/ai-agents/assistants?assistant=${selected.id}` : '/ai-agents/assistants?list'
  const openCreate = () => go(selected ? `${here}&new` : '/ai-agents/assistants?new')

  const confirmDelete = (assistant: AssistantSummary) =>
    startDeleting(
      guardAction(async () => {
        const result = await deleteAssistant(assistant.id)
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        toast.success(`${assistant.name} deleted`)
        setToDelete(null)
        // Deleting the open assistant: go back to the list (the first one opens).
        if (selected?.id === assistant.id) router.push('/ai-agents/assistants')
        router.refresh()
      }),
    )

  // On phones, a default pick keeps the list in front; md+ shows both side by side anyway.
  const detailOpen = Boolean(selected && !props.autoSelected)

  return (
    <PlainControls>
      <div className="flex h-full min-h-0 w-full flex-col overflow-hidden border-t border-border bg-background md:flex-row">
      {/* Phones: the list, or the open assistant with a Back button. md+: the rail beside it. */}
      <aside className={cn('min-h-0 w-full flex-1 md:w-auto md:flex-none', detailOpen ? 'hidden md:flex' : 'flex')}>
        <AssistantRail
          assistants={assistants}
          activeId={selected?.id ?? null}
          initialCollapsed={props.railCollapsed}
          onOpen={(assistant) => go(`/ai-agents/assistants?assistant=${assistant.id}`)}
          onCreate={openCreate}
          onDelete={setToDelete}
          onShowDetail={selected ? () => go(`/ai-agents/assistants?assistant=${selected.id}`) : undefined}
        />
      </aside>

      <section className={cn('min-h-0 min-w-0 flex-1 flex-col', detailOpen ? 'flex' : 'hidden md:flex')}>
        {selected && props.behaviour ? (
          <AssistantDetail
            {...props}
            assistant={selected}
            behaviour={props.behaviour}
            onDirtyChange={onDirtyChange}
            onCreate={openCreate}
            onShowList={() => go(`/ai-agents/assistants?assistant=${selected.id}&list`)}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
            {assistants.length ? 'Pick an assistant on the left.' : 'No assistants yet.'}
            <Button size="sm" onClick={openCreate}>
              + Add assistant
            </Button>
          </div>
        )}
      </section>

      <NewAssistantWizard
        key={newService ?? 'closed'}
        open={Boolean(newService)}
        initialService={newService && newService !== 'pick' ? newService : null}
        businessName={props.businessName}
        websiteUrl={props.websiteUrl}
        onClose={() => router.replace(here)}
        onCreated={(id) => {
          router.push(`/ai-agents/assistants?assistant=${id}`)
          router.refresh()
        }}
      />

      <AlertDialog open={Boolean(toDelete)} onOpenChange={(open) => !open && !deleting && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {toDelete?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete?.inUse.length
                ? `It runs ${toDelete.inUse.map((target) => ASSISTANT_SERVICE_META[target].label).join(', ')}. Those services go offline until you pick another assistant. `
                : ''}
              This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={(event) => {
                event.preventDefault()
                if (toDelete) confirmDelete(toDelete)
              }}
            >
              {deleting ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      </div>
    </PlainControls>
  )
}

function AssistantDetail({
  assistant,
  assistants,
  businessName,
  behaviour,
  roomName,
  tour,
  tourAssistantId,
  openTour,
  engine,
  voiceLabel,
  voiceSpeaksBangla,
  ownerEmail,
  emailReady,
  onDirtyChange,
  onCreate,
  onShowList,
}: Props & {
  assistant: AssistantSummary
  behaviour: AssistantBehaviour
  onDirtyChange: (dirty: boolean) => void
  onCreate: () => void
  onShowList: () => void
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(assistant.name)
  const [promptDirty, setPromptDirty] = useState(false)
  const services = servicesFor(assistant)
  const live = (target: AssistantService) => assistant.inUse.includes(target)
  const firstService: AssistantService = assistant.service ?? assistant.inUse[0] ?? 'chat'
  // The drawer: which editor it shows, and whether it's open. The behaviour editor for `service`
  // stays mounted while closed, so its unsaved edits survive closing the drawer.
  const startOnTour = Boolean(openTour && tour)
  const [drawer, setDrawer] = useState<{ open: boolean; target: ConfigTarget; nonce: number }>({
    open: startOnTour,
    target: startOnTour ? { group: 'behaviour', service: 'tour' } : { group: 'prompt' },
    nonce: 0,
  })
  const [service, setService] = useState<AssistantService>(startOnTour ? 'tour' : firstService)

  const handleDirty = useCallback(
    (dirty: boolean) => {
      setPromptDirty(dirty)
      onDirtyChange(dirty)
    },
    [onDirtyChange],
  )

  const openConfig = (target: ConfigTarget) => {
    if (target.group === 'behaviour') setService(target.service)
    setDrawer((current) => ({ open: true, target, nonce: current.nonce + 1 }))
  }

  const onConfigure = (configKey: string) => {
    // Another agent runs this channel: open that agent.
    if (configKey.startsWith('assistant:')) {
      if (promptDirty && !window.confirm('You have unsaved changes to this prompt. Leave without saving?')) return
      router.push(`/ai-agents/assistants?assistant=${encodeURIComponent(configKey.slice('assistant:'.length))}`)
      return
    }
    if (configKey === 'lead-automation') {
      if (promptDirty && !window.confirm('You have unsaved changes to this prompt. Leave without saving?')) return
      router.push('/lead/automation#from-whatsapp')
      return
    }
    if (configKey === 'engine') {
      if (promptDirty && !window.confirm('You have unsaved changes to this prompt. Leave without saving?')) return
      router.push('/ai-agents/config#ai-engine')
      return
    }
    const target = parseConfigKey(configKey)
    if (target) openConfig(target)
  }

  const run = (action: () => Promise<{ ok: true } | { ok: false; error: string }>, success: string, after?: () => void) =>
    startTransition(
      guardAction(async () => {
        const result = await action()
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        toast.success(success)
        after?.()
        router.refresh()
      }),
    )

  const saveName = () => {
    const clean = name.trim()
    if (!clean || clean === assistant.name) {
      setName(assistant.name)
      setRenaming(false)
      return
    }
    run(() => renameAssistant(assistant.id, clean), 'Renamed', () => setRenaming(false))
  }

  const runFor = (target: SlotService) =>
    run(() => linkAssistantToService(target, assistant.id), target === 'tour' ? 'Now guiding your Tour' : `Now running ${ASSISTANT_SERVICE_META[target].label}`)

  // The workflow title doubles as the rename control.
  const titleSlot = renaming ? (
    <form
      className="flex items-center gap-1.5"
      onSubmit={(event) => {
        event.preventDefault()
        saveName()
      }}
    >
      <Input value={name} maxLength={80} autoFocus onChange={(e) => setName(e.target.value)} onBlur={saveName} className="h-7 text-sm" aria-label="Assistant name" />
      <Button type="submit" size="icon" variant="ghost" className="h-7 w-7" aria-label="Save name">
        <Check className="h-4 w-4" />
      </Button>
    </form>
  ) : (
    <button type="button" onClick={() => setRenaming(true)} className="group flex max-w-full items-center gap-1.5 text-left" title="Rename assistant">
      <h1 className="truncate text-sm font-semibold">{assistant.name}</h1>
      <Pencil className="h-3 w-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
    </button>
  )

  const activeTarget = drawer.open ? drawer.target : null
  const focusService = drawer.target.group === 'behaviour' ? drawer.target.service : service

  const behaviourEditor =
    service === 'chat' ? (
      <ChatConfigurator
        key={`chat-${assistant.id}`}
        mode="assistant"
        roomName={roomName}
        assistant={{ id: assistant.id, name: assistant.name }}
        initialConfig={behaviour.chat}
        live={live('chat')}
      />
    ) : service === 'voice' ? (
      <SpeakConfigurator
        key={`voice-${assistant.id}`}
        mode="assistant"
        roomName={roomName}
        assistant={{ id: assistant.id, name: assistant.name, firstMessage: assistant.firstMessage, language: assistant.language }}
        initialConfig={behaviour.voice}
        live={live('voice')}
        voiceLabel={voiceLabel}
        voiceSpeaksBangla={voiceSpeaksBangla}
      />
    ) : service === 'form' ? (
      <FormConfigurator
        key={`form-${assistant.id}`}
        mode="assistant"
        roomName={roomName}
        assistant={{ id: assistant.id, name: assistant.name }}
        initialConfig={behaviour.form}
        live={live('form')}
        ownerEmail={ownerEmail}
        emailReady={emailReady}
      />
    ) : service === 'whatsapp' ? (
      <WhatsAppBehaviourEditor
        key={`whatsapp-${assistant.id}`}
        assistant={assistant}
        live={live('whatsapp')}
        pending={pending}
        onUse={() => runFor('whatsapp')}
        onEditPrompt={() => openConfig({ group: 'prompt', section: 'system' })}
      />
    ) : service === 'email' || service === 'project' ? (
      <ChannelBehaviour
        service={service}
        assistant={assistant}
        live={live(service)}
        pending={pending}
        onUse={() => (service === 'project' ? undefined : runFor(service))}
      />
    ) : tour && tourAssistantId === assistant.id ? (
      <TourPages assistantId={assistant.id} assistantName={assistant.name} tour={tour} />
    ) : (
      <div className="rounded-2xl border border-dashed border-border p-6 text-center">
        <p className="font-medium">This guide isn&apos;t running your tour</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
          Your website has one tour. Make this assistant its guide to add your pages and edit what it says at each section.
        </p>
        <Button className="mt-4" disabled={pending} onClick={() => runFor('tour')}>
          Use for Tour
        </Button>
      </div>
    )

  return (
    <div className="min-h-0 flex-1">
      <AssistantWorkflow
        assistant={assistant}
        assistants={assistants}
        businessName={businessName}
        engine={engine}
        emailReady={emailReady}
        titleSlot={titleSlot}
        primaryAction={{ label: '+ Add assistant', onClick: onCreate }}
        markAction={{ label: 'Show assistants', icon: <PanelLeftOpen aria-hidden />, onClick: onShowList }}
        onConfigure={onConfigure}
        stackTop={
          <ConfigStack
            assistant={assistant}
            services={services}
            promptDirty={promptDirty}
            active={activeTarget}
            focusService={focusService}
            onOpen={openConfig}
          />
        }
        stackMarks={[
          { id: 'connect', label: 'C', title: 'Connect', active: activeTarget?.group === 'connect', onClick: () => openConfig({ group: 'connect', section: 'claude' }) },
          { id: 'prompt', label: 'P', title: 'Prompt', active: activeTarget?.group === 'prompt', onClick: () => openConfig({ group: 'prompt' }) },
          { id: 'behaviour', label: 'B', title: 'Behaviour', active: activeTarget?.group === 'behaviour', onClick: () => openConfig({ group: 'behaviour', service }) },
        ]}
        overlay={
          <ConfigDrawer
            open={drawer.open}
            target={drawer.target}
            nonce={drawer.nonce}
            live={drawer.target.group === 'behaviour' ? live(drawer.target.service) : false}
            pending={pending}
            onUseFor={runFor}
            onSection={(section) =>
              openConfig(drawer.target.group === 'prompt' ? { group: 'prompt', section } : { ...drawer.target, section })
            }
            onClose={() => setDrawer((current) => ({ ...current, open: false }))}
            connect={
              <AgentConnect
                client={drawer.target.group === 'connect' && isConnectClient(drawer.target.section) ? drawer.target.section : 'claude'}
                assistant={assistant}
                service={service}
              />
            }
            prompt={
              <AssistantPromptCard
                assistant={{
                  id: assistant.id,
                  name: assistant.name,
                  firstMessage: assistant.firstMessage,
                  systemPrompt: assistant.systemPrompt,
                  language: assistant.language,
                }}
                onDirtyChange={handleDirty}
              />
            }
            behaviour={behaviourEditor}
          />
        }
      />
    </div>
  )
}

const CHANNEL_NOTES: Record<'email' | 'project', string> = {
  email: 'Drafts a reply to every email that is not about a project. The draft waits in Messages: you check it and press Send.',
  project: 'Answers about this project only, on its page, on calls, on WhatsApp and by email. Its price, dates and details come from the project itself, so they are never out of date here.',
}

/** Email and project assistants: everything they do is in their prompt. */
function ChannelBehaviour({
  service,
  assistant,
  live,
  pending,
  onUse,
}: {
  service: 'email' | 'project'
  assistant: AssistantSummary
  live: boolean
  pending: boolean
  onUse: () => void
}) {
  const href = service === 'project' && assistant.project ? `/projects/${assistant.project.id}` : ASSISTANT_SERVICE_META[service].servicePath
  return (
    <div className="rounded-2xl border border-border p-6">
      <p className="font-medium">
        {service === 'project' && assistant.project ? assistant.project.title : ASSISTANT_SERVICE_META[service].label}
        <span className="ml-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{live ? 'live' : 'off'}</span>
      </p>
      <p className="mt-1 text-sm text-muted-foreground">{CHANNEL_NOTES[service]}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {!live && service !== 'project' ? (
          <Button disabled={pending} onClick={onUse}>
            Use for {ASSISTANT_SERVICE_META[service].label}
          </Button>
        ) : null}
        <Button variant="outline" asChild>
          <Link href={href}>{service === 'project' ? 'Open the project' : 'Open Messages'}</Link>
        </Button>
      </div>
    </div>
  )
}
