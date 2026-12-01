import { redirect } from 'next/navigation'

/** The old Business page: each part now lives under AI Agents → Brain. Old links land on the right one. */
const MOVED: Record<string, string> = {
  services: '/ai-agents/brain/menu',
  keyDates: '/ai-agents/brain/menu',
  docs: '/ai-agents/brain/docs',
  social: '/ai-agents/brain/links',
  footer: '/ai-agents/brain/contact',
}

export default async function OldBusinessPage({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const { section } = await searchParams
  redirect((section && MOVED[section]) || '/ai-agents/brain')
}
