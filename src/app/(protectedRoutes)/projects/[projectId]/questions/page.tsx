import { notFound, redirect } from 'next/navigation'
import { onAuthenticateUser } from '@/actions/auth'
import { WEBINAR_STATUS_LABEL } from '@/lib/offers/offerSummary'
import { prismaClient } from '@/lib/prismaClient'
import { loadQuestionGroups } from '@/lib/questions/questionGroups'
import { QuestionGroupsView } from '../../_components/QuestionGroupsView'
import { QuestionsShell } from '../../_components/QuestionsShell'
import { projectLook } from '../../_lib/projectLook'

type Props = { params: Promise<{ projectId: string }> }

/** One project's questions: what buyers asked its AI, grouped, with the creator's answers, over the project's own cover. */
export default async function ProjectQuestionsPage({ params }: Props) {
  const [{ projectId }, auth] = await Promise.all([params, onAuthenticateUser()])
  if (!auth.user) redirect('/sign-in')
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) notFound()

  const project = await prismaClient.webinar.findFirst({
    where: { id: projectId, presenterId: auth.user.id, deletedAt: null },
    select: { id: true, title: true, kind: true, thumbnail: true, webinarStatus: true },
  })
  if (!project) notFound()
  const groups = await loadQuestionGroups(auth.user.id, project.id)

  const isProduct = project.kind === 'PRODUCT'
  const eyebrow = ['Questions', isProduct ? 'Product' : 'Webinar', isProduct ? null : WEBINAR_STATUS_LABEL[project.webinarStatus]]
    .filter(Boolean)
    .join(' · ')

  return (
    <QuestionsShell
      look={projectLook({ id: project.id, thumbnail: project.thumbnail, live: !isProduct && project.webinarStatus === 'LIVE' })}
      eyebrow={eyebrow}
      title={project.title}
      subtitle="What buyers asked this project's AI, grouped by meaning."
      showConversations
    >
      <QuestionGroupsView groups={groups} general={false} />
    </QuestionsShell>
  )
}
