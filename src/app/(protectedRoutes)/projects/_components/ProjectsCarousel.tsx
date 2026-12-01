'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { format } from 'date-fns'
import { HeroCarousel, type HeroCarouselItem } from '@/components/ui/hero-carousel'
import type { CreatorOfferItem } from '@/lib/offers/creatorOffers'
import { WEBINAR_STATUS_LABEL, formatOfferPrice, isWebinarOver } from '@/lib/offers/offerSummary'
import { MONO_LABEL, projectLook } from '../_lib/projectLook'

/**
 * Where a project opens: an upcoming webinar opens its host room, everything else its settings.
 * Buyers' chats and calls are in Messages.
 */
function hrefsFor(project: CreatorOfferItem) {
  const isProduct = project.kind === 'PRODUCT'
  const webinarOver = project.status !== null && isWebinarOver(project.status)
  const editHref = `/projects?edit=${project.id}`
  const roomHref = !isProduct && project.slug && !webinarOver ? `/live/${project.slug}/room` : null
  return { editHref, roomHref, openHref: roomHref ?? editHref }
}

/** Actions in the carousel's own type: small mono capitals, no pills or icons. The first one is underlined. */
const ACTION = `${MONO_LABEL} underline-offset-[6px] transition-colors hover:underline focus-visible:underline focus-visible:outline-none`
const PRIMARY_ACTION = `${ACTION} text-white underline`
const SECONDARY_ACTION = `${ACTION} text-white/75 hover:text-white`

/** Products and webinars as a filmstrip hero: the focused one fills the background, with its actions. */
export function ProjectsCarousel({ projects }: { projects: CreatorOfferItem[] }) {
  const router = useRouter()

  const items: HeroCarouselItem[] = projects.map((project) => {
    const { editHref, roomHref } = hrefsFor(project)
    const credit = [
      project.kind === 'PRODUCT' ? 'Product' : 'Webinar',
      project.status ? WEBINAR_STATUS_LABEL[project.status] : null,
      project.onBusiness ? 'On business' : null,
    ]
      .filter(Boolean)
      .join(' · ')
    const meta = [
      project.startTime ? format(new Date(project.startTime), 'EEE dd MMM · HH:mm') : null,
      project.price ? formatOfferPrice(project.price) : 'No price yet',
    ].filter((fact): fact is string => Boolean(fact))

    const look = projectLook({ id: project.id, thumbnail: project.thumbnail, live: project.status === 'LIVE' })

    return {
      id: project.id,
      // Titles stay exactly as written (Bangla included).
      title: project.title,
      image: look.image,
      credit,
      meta,
      accent: look.accent,
      actions: (
        <>
          {roomHref ? (
            <Link href={roomHref} className={PRIMARY_ACTION}>
              Open room
            </Link>
          ) : null}
          <Link href={editHref} scroll={false} className={roomHref ? SECONDARY_ACTION : PRIMARY_ACTION}>
            Edit
          </Link>
          <Link href={`/projects/${project.id}/questions`} className={SECONDARY_ACTION}>
            Questions
          </Link>
          {project.description ? <span className="line-clamp-1 max-w-[28rem] text-[13px] text-white/70">{project.description}</span> : null}
        </>
      ),
    }
  })

  return (
    <HeroCarousel
      items={items}
      ariaLabel="Your products and webinars. Use the arrow keys to move, Enter to open."
      keyboardScope="page"
      onOpen={(index) => {
        const project = projects[index]
        if (project) router.push(hrefsFor(project).openHref, { scroll: false })
      }}
    />
  )
}
