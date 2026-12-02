import 'server-only'
import { decryptedApiKey } from './connection'
import { getBusinessAccountId, KapsoError, listApprovedTemplates, type WhatsAppTemplate } from './kapso'

/**
 * A creator's approved WhatsApp templates, for starting (or reopening) a chat after the 24-hour
 * window. The business account id behind a number never changes, so it is remembered per process.
 */
const accountByNumber = new Map<string, string>()

export async function whatsAppTemplatesFor(userId: string): Promise<WhatsAppTemplate[]> {
  const connection = await decryptedApiKey(userId)
  if (!connection) throw new Error('Connect WhatsApp in Integrations first.')
  try {
    let account = accountByNumber.get(connection.phoneNumberId)
    if (!account) {
      account = (await getBusinessAccountId(connection.apiKey, connection.phoneNumberId)) ?? undefined
      if (!account) throw new Error('Kapso did not say which WhatsApp Business Account this number is on.')
      accountByNumber.set(connection.phoneNumberId, account)
    }
    return await listApprovedTemplates(connection.apiKey, account)
  } catch (error) {
    if (error instanceof KapsoError) throw new Error(`Kapso could not list your templates (${error.status}): ${error.message}`)
    throw error
  }
}
