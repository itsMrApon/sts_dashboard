/**
 * How a project looks across /projects: its cover (or the STS artwork) and the hue its background is
 * graded to. Pure, so the carousel (client) and the questions pages (server) agree.
 */

/** Projects without their own cover get the STS artwork, graded in its own purple. */
export const DEFAULT_PROJECT_COVER = '/default-project-cover.webp'
const DEFAULT_COVER_ACCENT = '#7b3fe4'
const LIVE_ACCENT = '#e5231b'
/** Background hues, picked per project from its id so a project keeps its colour across visits. */
const ACCENTS = ['#7b61ff', '#2f7bff', '#00a6d6', '#14b8a6', '#ff2f9c', '#ff6a3d', '#4356c8', '#c026d3']

export type ProjectLook = { image: string; accent: string }

export function projectLook(project: { id: string; thumbnail: string | null; live?: boolean }): ProjectLook {
  if (!project.thumbnail) return { image: DEFAULT_PROJECT_COVER, accent: project.live ? LIVE_ACCENT : DEFAULT_COVER_ACCENT }
  if (project.live) return { image: project.thumbnail, accent: LIVE_ACCENT }
  let hash = 0
  for (const char of project.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return { image: project.thumbnail, accent: ACCENTS[hash % ACCENTS.length]! }
}

/** The STS look, for pages that belong to no one project (General questions). */
export const DEFAULT_LOOK: ProjectLook = { image: DEFAULT_PROJECT_COVER, accent: DEFAULT_COVER_ACCENT }

/** The carousel's type: small mono capitals. */
export const MONO_LABEL = 'font-mono text-[12px] uppercase tracking-[0.14em]'
