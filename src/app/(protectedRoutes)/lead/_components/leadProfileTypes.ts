import type { MeetingScoreDetail } from '@/lib/leads/scoreTypes'
import type { ProjectFormSnapshot } from '@/lib/leads/projectFormByEmail'
import type { LeadWhatsAppChat } from '@/lib/whatsapp/leadChat'
import type { LeadAsked } from '@/lib/leads/asked'

export type LeadMeetingScore = MeetingScoreDetail

export type LeadProfileMeeting = {
  id: string
  summary: string | null
  recordedAt: string
  fathomUrl: string | null
  score: LeadMeetingScore | null
  scoreHistory?: LeadMeetingScore[]
  /** Notes imported by hand (Yogurt export or typed), not from Fathom. */
  imported?: boolean
}

export type LeadProfileData = {
  id: string
  name: string
  email: string
  emailIsSynthetic: boolean
  company: string | null
  notes: string | null
  phone?: string | null
  website?: string | null
  address?: string | null
  /** Google Maps: category, stars and review count. */
  maps?: { category: string | null; rating: number | null; reviews: number | null } | null
  source?: 'MEETING' | 'BUSINESS'
  selectedAgentId: string | null
  lastAppointmentAt: string | null
  nextFollowUpAt?: string | null
  updatedAt: string
  kind: 'Instant' | 'Calendar' | 'Business'
  status: 'Scored' | 'Needs score' | 'No summary'
  outboundStatus?: 'NEW' | 'ON_PROCESS' | 'DONE'
  research: unknown
  /** WhatsApp leads: WAITING for the creator's approval to research, APPROVED or SKIPPED. */
  researchReview?: string | null
  /** Approved to approach (Lead → Calendar): the plan and its slot. */
  approach?: {
    approvedAt: string | null
    channel: string | null
    note: string | null
    priority: number | null
    approachAt: string | null
    approachedAt: string | null
    /** How it ended (Lead → Automation's Won / Not a fit). */
    outcome: 'WON' | 'NOT_A_FIT' | null
    outcomeAt: string | null
    /** They wrote back after the approach. */
    repliedAt: string | null
    followUpRound: number
    /** Clicked a follow-up email. */
    hotAt: string | null
    mauticFollowUpAt: string | null
    mauticOpenedAt: string | null
    mauticStopReason: string | null
  }
  /** Asked: the problem they named and what it costs them. */
  asked?: LeadAsked | null
  /** Their WhatsApp chat with the business, when they messaged. */
  whatsapp?: LeadWhatsAppChat | null
  form: ProjectFormSnapshot | null
  activities?: Array<{
    id: string
    type: string
    note: string | null
    scheduledAt: string | null
    meetLink: string | null
    createdAt: string
  }>
  meeting: LeadProfileMeeting | null
  meetings: LeadProfileMeeting[]
}
