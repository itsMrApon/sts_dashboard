import 'server-only'
import { Prisma } from '@prisma/client'
import { prismaClient } from '@/lib/prismaClient'
import { listMemories, readCursor } from '@/lib/brain/memory/memoryStore'
import type { MemoryView } from '@/lib/brain/memory/memoryTypes'
import { getBusinessServices } from '@/lib/services/serviceConfig'
import { loadServicesContext } from '../../../services/_lib/servicesContext'

/** Where memories come from (left of the pipeline) and who reads them (right). */
export type MemorySourceNodeId = 'website' | 'conversation' | 'call' | 'meeting' | 'leads'
export type MemoryReaderNodeId = 'chat' | 'voice' | 'messages' | 'agents'

export type MemorySourceNode = { id: MemorySourceNodeId; name: string; category: string; status: string; muted: boolean }
export type MemoryReaderNode = { id: MemoryReaderNodeId; name: string; category: string; status: string; muted: boolean; href: string }

export type MemoryData = {
  sources: MemorySourceNode[]
  readers: MemoryReaderNode[]
  suggested: MemoryView[]
  approved: MemoryView[]
  website: { host: string | null; live: boolean; lastReadAt: string | null }
}

const RECENT_DAYS = 30
const plural = (count: number, word: string) => `${count.toLocaleString('en-US')} ${word}${count === 1 ? '' : 's'}`
const shortDate = (date: Date) => new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(date)

function hostOf(origin: string | null): string | null {
  if (!origin) return null
  try {
    return new URL(origin).host
  } catch {
    return origin
  }
}

export async function loadMemoryData(): Promise<MemoryData> {
  const { business, user, connection } = await loadServicesContext()
  const since = new Date(Date.now() - RECENT_DAYS * 24 * 60 * 60 * 1000)
  const [memories, websiteReadAt, conversations, calls, meetings, researched, services, agentTokens] = await Promise.all([
    listMemories(user.id),
    readCursor(user.id, 'website'),
    prismaClient.messageConversation.count({
      where: { channel: { userId: user.id }, updatedAt: { gte: since }, NOT: { externalId: { startsWith: 'assistant:' } } },
    }),
    prismaClient.callTranscript.count({ where: { userId: user.id, createdAt: { gte: since } } }),
    prismaClient.callIntelMeeting.count({ where: { userId: user.id, createdAt: { gte: since } } }),
    prismaClient.callIntelLead.count({ where: { userId: user.id, NOT: { webResearchJson: { equals: Prisma.AnyNull } } } }),
    getBusinessServices(business.workspaceId),
    prismaClient.cliToken.count({ where: { userId: user.id, revokedAt: null } }),
  ])

  const host = hostOf(connection.origin)
  const live = Boolean(connection.origin) && !connection.localOnly

  return {
    sources: [
      {
        id: 'website',
        name: 'Website',
        category: host ?? 'Not connected',
        status: !live ? 'Connect your live site' : websiteReadAt ? `Read ${shortDate(websiteReadAt)}` : 'Not read yet',
        muted: !live,
      },
      { id: 'conversation', name: 'Chats and email', category: 'Last 30 days', status: plural(conversations, 'chat'), muted: conversations === 0 },
      { id: 'call', name: 'Calls', category: 'Voice AI and phone', status: plural(calls, 'call'), muted: calls === 0 },
      { id: 'meeting', name: 'Meetings', category: 'Fathom', status: plural(meetings, 'meeting'), muted: meetings === 0 },
      // Lead research is read live in each chat with that person, never copied into Memory.
      { id: 'leads', name: 'Lead research', category: 'Read live, per person', status: `${researched.toLocaleString('en-US')} ${researched === 1 ? 'person' : 'people'} researched`, muted: researched === 0 },
    ],
    readers: [
      {
        id: 'chat',
        name: 'Chat AI',
        category: 'Website, project page, email, WhatsApp',
        status: services.chat.enabled ? 'On' : 'Off',
        muted: !services.chat.enabled,
        href: '/services/chat',
      },
      { id: 'voice', name: 'Voice AI', category: 'Calls', status: services.speak.enabled ? 'On' : 'Off', muted: !services.speak.enabled, href: '/services/speak' },
      { id: 'messages', name: 'Write with AI', category: 'Messages drafts', status: 'Always', muted: false, href: '/social/message' },
      {
        id: 'agents',
        name: 'Your AI agents',
        category: 'Claude, Codex, Cursor',
        status: agentTokens > 0 ? 'Connected' : 'Not connected',
        muted: agentTokens === 0,
        href: '/ai-agents',
      },
    ],
    suggested: memories.suggested,
    approved: memories.approved,
    website: { host, live, lastReadAt: websiteReadAt?.toISOString() ?? null },
  }
}
