export type PartnerPreset = {
  kind: string
  label: string
  description: string
  defaultUrl: string
  chipClassName: string
}

/**
 * Every partner app, in the order Integrations → Partner apps lists them. This is the one list:
 * the partner page, the folder, the tool registry and the agent bridge all read it, so a new
 * partner is one entry here plus its install recipe (integrationPrompts) and guide (integrationGuides).
 */
export const PARTNER_PRESETS: PartnerPreset[] = [
  {
    kind: 'medusa',
    label: 'Medusa.js',
    description: 'Commerce catalog, orders, and sales (Docker REST/MCP)',
    defaultUrl: 'http://localhost:9001',
    chipClassName: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/40',
  },
  {
    kind: 'erpnext',
    label: 'ERPNext',
    description: 'ERP documents, inventory, and POS (Docker REST)',
    defaultUrl: 'http://localhost:8080',
    chipClassName: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/40',
  },
  {
    kind: 'n8n',
    label: 'n8n',
    description: 'Workflow automation via MCP/SSE or webhooks',
    defaultUrl: 'http://localhost:5678/mcp',
    chipClassName: 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/40',
  },
  {
    kind: 'openseo',
    label: 'OpenSEO',
    description: 'Keywords, rankings, local SEO and site audits from your OpenSEO (MCP)',
    defaultUrl: 'http://localhost:3001/mcp',
    chipClassName: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/40',
  },
  {
    kind: 'openreply',
    label: 'OpenReply',
    description: 'Instagram comment-to-DM campaigns on your own OpenReply, written from your Brain (MCP)',
    defaultUrl: 'http://localhost:3040/api/mcp',
    chipClassName: 'bg-pink-500/15 text-pink-700 dark:text-pink-300 border-pink-500/40',
  },
  {
    kind: 'custom',
    label: 'Custom MCP',
    description: 'Any MCP server URL (stdio bridge or HTTP)',
    defaultUrl: 'https://',
    chipClassName: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40',
  },
]

/** Partner kinds with a fixed connector (everything but the custom MCP server). */
export const BUILTIN_PARTNER_KINDS: string[] = PARTNER_PRESETS.map((preset) => preset.kind).filter((kind) => kind !== 'custom')

/** Every partner kind, custom included. */
export const PARTNER_KINDS: string[] = PARTNER_PRESETS.map((preset) => preset.kind)
