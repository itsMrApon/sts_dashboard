import { redirect } from 'next/navigation'

/**
 * A lead now lives in Messages (their panel, call guide and AI chat), not on a page of its own.
 * Old links (/lead/<id> from Home, the calendar, lists and emails) open them there, over the lead list.
 */
export default async function LeadProfilePage({ params }: { params: Promise<{ leadId: string }> }) {
  const { leadId } = await params
  if (!/^[0-9a-f-]{36}$/i.test(leadId)) redirect('/lead/list')
  redirect(`/lead/list?inbox=${encodeURIComponent(`lead:${leadId}`)}`)
}
