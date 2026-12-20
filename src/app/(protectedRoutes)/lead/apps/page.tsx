import { redirect } from 'next/navigation'

/** Lead → Apps is now Lead → Import; old links and bookmarks land there. */
export default function LeadAppsMoved() {
  redirect('/lead/import')
}
