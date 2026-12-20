/** Lead page → Send a project. Client-safe view types (dates are ISO strings). */

export type LeadProjectOption = {
  id: string
  title: string
  kind: 'PRODUCT' | 'WEBINAR'
  /** This project's Suggest-for-leads setting matches the lead. */
  fits: boolean
}

export type LeadProjectOrderState = 'paid' | 'deposit' | 'started' | null

export type LeadProjectLinkView = {
  webinarId: string
  projectTitle: string
  url: string
  sentAt: string | null
  firstOpenedAt: string | null
  lastOpenedAt: string | null
  openCount: number
  chatCount: number
  callCount: number
  order: LeadProjectOrderState
}

export type LeadProjectPanel = {
  projects: LeadProjectOption[]
  /** The project pre-selected for this lead: the best fit, else the newest project. */
  suggestedId: string | null
  link: LeadProjectLinkView | null
}

/** Sales project → Sent to leads. */
export type ProjectLeadRow = {
  leadId: string
  name: string
  sentAt: string | null
  openCount: number
  chatCount: number
  callCount: number
  order: LeadProjectOrderState
}
