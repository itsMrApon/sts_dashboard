import 'server-only'
import type { Prisma } from '@prisma/client'
import { prismaClient } from '@/lib/prismaClient'
import type { CreatorBusiness } from '@/lib/business/creatorBusiness'
import { getWebsiteConnection } from '@/lib/embed/websiteConnection'
import { readPageSections, type PageReadResult } from '@/lib/wizard/pageSections'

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
  const sectionText = Object.fromEntries(page.sections.map((section) => [section.name, section.text]))
  await prismaClient.websitePage.upsert({
    where: { workspaceId_path: { workspaceId: business.workspaceId, path } },
    create: {
      workspaceId: business.workspaceId,
      path,
      sections: page.sections.map((section) => section.name),
      sectionText: sectionText as Prisma.InputJsonObject,
      readAt: new Date(),
    },
    // Section names from the page's HTML win; a page drawn in the browser keeps the SDK's names.
    update: {
      ...(page.sections.length ? { sections: page.sections.map((section) => section.name) } : {}),
      sectionText: sectionText as Prisma.InputJsonObject,
      readAt: new Date(),
    },
  })
  return page
}
