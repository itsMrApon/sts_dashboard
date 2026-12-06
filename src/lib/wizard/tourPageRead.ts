import 'server-only'
import type { Prisma } from '@prisma/client'
import { prismaClient } from '@/lib/prismaClient'
import type { CreatorBusiness } from '@/lib/business/creatorBusiness'
import { getWebsiteConnection } from '@/lib/embed/websiteConnection'
import { readPageSections, type PageReadResult, type PageSection } from '@/lib/wizard/pageSections'

/**
 * Reads one page of the creator's connected website (the live address, or localhost while
 * testing) and keeps what each tour section says on its WebsitePage row, next to the section
 * names the SDK reported. Support → Tour and the Tour assistant use it.
 */
export async function readTourPage(business: CreatorBusiness, path: string): Promise<PageReadResult> {
  const connection = await getWebsiteConnection(business.roomName)
  if (!connection.origin) return { ok: false, error: 'Connect your website first (Services → Connection).' }
  const page = await readPageSections(connection.origin, path)
  if (!page.ok) return page
  await rememberPageSections(business, path, page.sections)
  return page
}

/**
 * Keeps what each tour section of a page says on its WebsitePage row: read from the live site
 * above, or sent by the creator's CLI / AI agent (read from their dev server or their repo).
 */
export async function rememberPageSections(business: CreatorBusiness, path: string, sections: PageSection[]): Promise<void> {
  const sectionText = Object.fromEntries(sections.map((section) => [section.name, section.text]))
  await prismaClient.websitePage.upsert({
    where: { workspaceId_path: { workspaceId: business.workspaceId, path } },
    create: {
      workspaceId: business.workspaceId,
      path,
      sections: sections.map((section) => section.name),
      sectionText: sectionText as Prisma.InputJsonObject,
      readAt: new Date(),
    },
    // Section names from the page's HTML win; a page drawn in the browser keeps the SDK's names.
    update: {
      ...(sections.length ? { sections: sections.map((section) => section.name) } : {}),
      sectionText: sectionText as Prisma.InputJsonObject,
      readAt: new Date(),
    },
  })
}
