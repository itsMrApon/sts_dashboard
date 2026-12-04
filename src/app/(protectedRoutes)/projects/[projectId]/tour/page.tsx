import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChevronLeft } from 'lucide-react'
import { onAuthenticateUser } from '@/actions/auth'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'
import { ensureOfferTour, getWizardForOwner } from '@/lib/wizard/wizardRepo'
import { isUuid } from '@/lib/uuid'
import { WizardConfigurator } from '../../../services/wizard/_components/configurator/WizardConfigurator'

type Props = { params: Promise<{ projectId: string }> }

/**
 * A project's guided tour: the steps its room plays beside Chat and Voice. It lives with the
 * project (not in Support → Tour, which is for your website's pages) and plays only in its room.
 */
export default async function ProjectTourPage({ params }: Props) {
  const { projectId } = await params
  if (!isUuid(projectId)) notFound()
  const auth = await onAuthenticateUser()
  if (!auth.user) notFound()

  const slug = await ensureOfferTour({ webinarId: projectId, userId: auth.user.id })
  const [wizard, business] = await Promise.all([
    slug ? getWizardForOwner(slug, auth.user.id) : null,
    getCreatorBusiness(auth.user.id),
  ])
  if (!wizard) notFound()

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 pb-24">
      <Link
        href={`/projects?edit=${projectId}`}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden />
        {wizard.product?.title ?? 'Project'}
      </Link>
      <WizardConfigurator key={wizard.slug} initialWizard={wizard} part="full" businessName={business?.name} />
    </div>
  )
}
