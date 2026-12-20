import 'server-only'
import { createHash } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { prismaClient } from '@/lib/prismaClient'
import {
  MEMORY_TEXT_MAX,
  MEMORY_TITLE_MAX,
  isMemoryArea,
  isMemoryKind,
  type MemoryArea,
  type MemoryKind,
  type MemorySource,
  type MemoryStatus,
  type MemoryView,
} from './memoryTypes'

/**
 * Reads and writes Brain → Memory. Memories are short notes with a pointer to their source; the
 * source itself (a chat, a call) is never copied here. Text is stored exactly as written, so
 * Bangla stays Bangla: only whitespace is tidied.
 */

export type MemoryDraft = {
  area: MemoryArea
  kind: MemoryKind
  title: string
  text: string
  source: MemorySource
  sourceId?: string | null
  sourceLabel?: string | null
  personEmail?: string | null
  personLeadId?: string | null
  replacesId?: string | null
}

const UUID_RE = /^[0-9a-f-]{36}$/i

const tidy = (value: string, max: number) => value.replace(/\s+/g, ' ').trim().slice(0, max)

/** Same note, same fingerprint: case, spacing and end punctuation (Bangla দাঁড়ি included) ignored. */
export function memoryFingerprint(text: string): string {
  const normal = text.toLowerCase().replace(/[\s.,!?।"'“”‘’]+/g, ' ').trim()
  return createHash('sha256').update(normal).digest('hex')
}

function normalEmail(value: string | null | undefined): string | null {
  const email = value?.trim().toLowerCase()
  return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email.slice(0, 255) : null
}

/** Saves new suggestions; a note already known (in any status) is skipped. Returns how many were new. */
export async function saveMemorySuggestions(userId: string, drafts: MemoryDraft[], status: MemoryStatus = 'SUGGESTED'): Promise<number> {
  const rows = drafts.flatMap((draft) => {
    const title = tidy(draft.title, MEMORY_TITLE_MAX)
    const text = tidy(draft.text, MEMORY_TEXT_MAX)
    if (!title || !text || !isMemoryArea(draft.area) || !isMemoryKind(draft.kind)) return []
    return [
      {
        userId,
        area: draft.area,
        kind: draft.kind,
        title,
        text,
        sourceType: draft.source,
        sourceId: draft.sourceId?.slice(0, 100) ?? null,
        sourceLabel: draft.sourceLabel?.slice(0, 200) ?? null,
        personEmail: normalEmail(draft.personEmail),
        personLeadId: draft.personLeadId && UUID_RE.test(draft.personLeadId) ? draft.personLeadId : null,
        replacesId: draft.replacesId ?? null,
        status,
        approvedAt: status === 'APPROVED' ? new Date() : null,
        fingerprint: memoryFingerprint(text),
      },
    ]
  })
  if (rows.length === 0) return 0
  const result = await prismaClient.brainMemory.createMany({ data: rows, skipDuplicates: true })
  return result.count
}

const VIEW_SELECT = {
  id: true,
  area: true,
  kind: true,
  title: true,
  text: true,
  sourceType: true,
  sourceLabel: true,
  personEmail: true,
  status: true,
  replacesId: true,
  updatedAt: true,
} satisfies Prisma.BrainMemorySelect

type ViewRow = Prisma.BrainMemoryGetPayload<{ select: typeof VIEW_SELECT }>

function toView(row: ViewRow, titles: Map<string, string>): MemoryView {
  return {
    id: row.id,
    area: isMemoryArea(row.area) ? row.area : 'ops',
    kind: isMemoryKind(row.kind) ? row.kind : 'fact',
    title: row.title,
    text: row.text,
    source: row.sourceType as MemorySource,
    sourceLabel: row.sourceLabel,
    personEmail: row.personEmail,
    status: row.status as MemoryStatus,
    replacesTitle: row.replacesId ? (titles.get(row.replacesId) ?? null) : null,
    at: row.updatedAt.toISOString(),
  }
}

/** Waiting and kept memories for the Memory page, newest first. */
export async function listMemories(userId: string): Promise<{ suggested: MemoryView[]; approved: MemoryView[] }> {
  const rows = await prismaClient.brainMemory.findMany({
    where: { userId, status: { in: ['SUGGESTED', 'APPROVED'] } },
    orderBy: { updatedAt: 'desc' },
    take: 500,
    select: VIEW_SELECT,
  })
  const titles = new Map(rows.map((row) => [row.id, row.title]))
  const views = rows.map((row) => toView(row, titles))
  return { suggested: views.filter((view) => view.status === 'SUGGESTED'), approved: views.filter((view) => view.status === 'APPROVED') }
}

export async function countSuggestedMemories(userId: string): Promise<number> {
  return prismaClient.brainMemory.count({ where: { userId, status: 'SUGGESTED' } })
}

/** Keeps a memory (optionally edited). A memory it replaces is archived in the same step. */
export async function approveMemory(
  userId: string,
  id: string,
  edit?: { title?: string; text?: string; area?: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const memory = await prismaClient.brainMemory.findFirst({ where: { id, userId }, select: { id: true, replacesId: true } })
  if (!memory) return { ok: false, error: 'That memory is gone. Refresh the page.' }
  const title = edit?.title !== undefined ? tidy(edit.title, MEMORY_TITLE_MAX) : undefined
  const text = edit?.text !== undefined ? tidy(edit.text, MEMORY_TEXT_MAX) : undefined
  if (title === '' || text === '') return { ok: false, error: 'A memory needs a title and a sentence.' }
  if (text !== undefined) {
    const clash = await prismaClient.brainMemory.findFirst({
      where: { userId, fingerprint: memoryFingerprint(text), id: { not: id } },
      select: { id: true },
    })
    if (clash) return { ok: false, error: 'Your Brain already has this memory.' }
  }
  await prismaClient.$transaction([
    prismaClient.brainMemory.update({
      where: { id },
      data: {
        status: 'APPROVED',
        approvedAt: new Date(),
        ...(title !== undefined ? { title } : {}),
        ...(text !== undefined ? { text, fingerprint: memoryFingerprint(text) } : {}),
        ...(isMemoryArea(edit?.area) ? { area: edit.area } : {}),
      },
    }),
    ...(memory.replacesId
      ? [prismaClient.brainMemory.updateMany({ where: { id: memory.replacesId, userId }, data: { status: 'ARCHIVED' } })]
      : []),
  ])
  return { ok: true }
}

/** Discards a suggestion or forgets a kept memory. Archived, not deleted, so it is never suggested again. */
export async function archiveMemory(userId: string, id: string): Promise<boolean> {
  const result = await prismaClient.brainMemory.updateMany({ where: { id, userId }, data: { status: 'ARCHIVED' } })
  return result.count > 0
}

/** Kept memories for the prompt: the most recently kept first. Person notes only for that person. */
export async function loadApprovedMemories(userId: string, options: { limit?: number; personEmail?: string | null } = {}) {
  const personEmail = normalEmail(options.personEmail)
  return prismaClient.brainMemory.findMany({
    where: { userId, status: 'APPROVED', personEmail: personEmail ?? null },
    orderBy: { approvedAt: { sort: 'desc', nulls: 'last' } },
    take: options.limit ?? 40,
    select: { id: true, area: true, title: true, text: true },
  })
}

/** Kept notes about one person: tied to their lead, or (older notes) to their email. */
export async function loadPersonMemories(
  userId: string,
  person: { leadId?: string | null; email?: string | null },
  limit = 10,
) {
  const email = normalEmail(person.email)
  const who = [...(person.leadId ? [{ personLeadId: person.leadId }] : []), ...(email ? [{ personEmail: email }] : [])]
  if (!who.length) return []
  return prismaClient.brainMemory.findMany({
    where: { userId, status: 'APPROVED', OR: who },
    orderBy: { approvedAt: { sort: 'desc', nulls: 'last' } },
    take: limit,
    select: { id: true, area: true, title: true, text: true, sourceLabel: true, approvedAt: true },
  })
}

export async function readCursor(userId: string, sourceType: MemorySource): Promise<Date | null> {
  const row = await prismaClient.brainMemoryCursor.findUnique({ where: { userId_sourceType: { userId, sourceType } } })
  return row?.scannedUntil ?? null
}

export async function writeCursor(userId: string, sourceType: MemorySource, scannedUntil: Date): Promise<void> {
  await prismaClient.brainMemoryCursor.upsert({
    where: { userId_sourceType: { userId, sourceType } },
    create: { userId, sourceType, scannedUntil },
    update: { scannedUntil },
  })
}
