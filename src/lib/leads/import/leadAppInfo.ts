import type { ImportApp, ImportColumnMapping } from './leadImportApps'

/**
 * The self-hosted apps a creator connects in Integrations and imports contacts from on Lead → Import:
 * Twenty (CRM), listmonk (newsletter) and Mautic (email marketing). Client-safe: names, fields and
 * help text only. The requests themselves are in leadAppClients.ts (server only).
 */

export const LEAD_APP_KINDS = ['twenty', 'listmonk', 'mautic'] as const
export type LeadAppKind = (typeof LEAD_APP_KINDS)[number]

export function isLeadAppKind(value: unknown): value is LeadAppKind {
  return typeof value === 'string' && (LEAD_APP_KINDS as readonly string[]).includes(value)
}

export type LeadAppSecretField = { name: 'apiKey' | 'username' | 'password'; label: string; placeholder: string; secret: boolean }

export type LeadAppInfo = {
  kind: LeadAppKind
  importApp: Extract<ImportApp, 'TWENTY' | 'LISTMONK' | 'MAUTIC'>
  label: string
  /** One line under the name in Integrations. */
  description: string
  urlPlaceholder: string
  fields: LeadAppSecretField[]
  /** Where the creator finds what to paste, shown under the form. */
  help: string
  /** What one import brings in, shown in its Lead → Import dialog. */
  imports: string
}

export const LEAD_APP_INFO: Record<LeadAppKind, LeadAppInfo> = {
  twenty: {
    kind: 'twenty',
    importApp: 'TWENTY',
    label: 'Twenty',
    description: 'Your CRM: people and their companies come in as leads',
    urlPlaceholder: 'https://crm.yourdomain.com',
    fields: [{ name: 'apiKey', label: 'API key', placeholder: 'Twenty API key', secret: true }],
    help: 'In Twenty: Settings → APIs & Webhooks → Create API key. Use the address you open Twenty at.',
    imports: 'Every person in your Twenty, with their job title, email, phone and company.',
  },
  listmonk: {
    kind: 'listmonk',
    importApp: 'LISTMONK',
    label: 'listmonk',
    description: 'Your newsletter: subscribers come in as leads',
    urlPlaceholder: 'https://newsletter.yourdomain.com',
    fields: [
      { name: 'username', label: 'API user', placeholder: 'API username', secret: false },
      { name: 'password', label: 'API token', placeholder: 'API token', secret: true },
    ],
    help: 'In listmonk: Admin → Users → New → type “API”. Paste its username and the token it shows once.',
    imports: 'Every subscriber who isn’t blocklisted, with the lists they’re on.',
  },
  mautic: {
    kind: 'mautic',
    importApp: 'MAUTIC',
    label: 'Mautic',
    description: 'Your email marketing: known contacts come in as leads',
    urlPlaceholder: 'https://mautic.yourdomain.com',
    fields: [
      { name: 'username', label: 'Username', placeholder: 'Mautic username', secret: false },
      { name: 'password', label: 'Password', placeholder: 'Mautic password', secret: true },
    ],
    help: 'In Mautic: Settings → Configuration → API Settings → turn on the API and HTTP basic auth. Use a user that can view and edit contacts and campaigns: Lead → Automation adds leads with no reply to your follow-up campaign.',
    imports: 'Every known contact (anonymous visitors are left out), with company, position and address.',
  },
}

/** Column names a fetched contact list comes back with: the lead field labels, so they map themselves. */
export const LEAD_APP_HEADERS = ['Name', 'Position', 'Email', 'Phone', 'Company', 'Website', 'Address', 'Notes'] as const

export const LEAD_APP_MAPPING: ImportColumnMapping = {
  name: 'Name',
  position: 'Position',
  email: 'Email',
  phone: 'Phone',
  company: 'Company',
  website: 'Website',
  address: 'Address',
  notes: 'Notes',
}
