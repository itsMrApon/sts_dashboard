import { redirect } from 'next/navigation'

/** Moved: this part of the business brain now lives under AI Agents → Brain. */
export default function MovedContactPage() {
  redirect('/ai-agents/brain/contact')
}
