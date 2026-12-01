import { redirect } from 'next/navigation'
import { onAuthenticateUser } from '@/actions/auth'
import { loadQuestionGroups } from '@/lib/questions/questionGroups'
import { QuestionGroupsView } from '../_components/QuestionGroupsView'
import { QuestionsShell } from '../_components/QuestionsShell'
import { DEFAULT_LOOK } from '../_lib/projectLook'

/** General questions: from website chats that were not about any one project, over the STS artwork. */
export default async function GeneralQuestionsPage() {
  const auth = await onAuthenticateUser()
  if (!auth.user) redirect('/sign-in')
  const groups = await loadQuestionGroups(auth.user.id, null)

  return (
    <QuestionsShell
      look={DEFAULT_LOOK}
      eyebrow="Questions · Website chat"
      title="General questions"
      subtitle="What customers asked in your website chat when they were not looking at a project."
    >
      <QuestionGroupsView groups={groups} general />
    </QuestionsShell>
  )
}
