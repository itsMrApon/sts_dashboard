'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { toast } from '@/lib/toast'
import { Textarea } from '@/components/ui/textarea'
import { answerQuestionGroup, refreshQuestionsNow, setQuestionGroupHidden } from '@/actions/questions'
import type { QuestionGroupView } from '@/lib/questions/questionGroups'
import { guardAction } from '@/lib/clientActionErrors'
import { cn } from '@/lib/utils'
import { MONO_LABEL } from '../_lib/projectLook'

type Props = {
  groups: QuestionGroupView[]
  /** General questions offer "Make it a new project"; a project's own do not. */
  general: boolean
}

const STATUS_LABEL: Record<QuestionGroupView['status'], string> = {
  OPEN: 'Not answered',
  ANSWERED: 'Answered',
  IGNORED: 'Hidden',
}

/** Text buttons in the carousel's type, for use over the project's graded cover. */
const TEXT_ACTION = cn(
  MONO_LABEL,
  'underline-offset-[6px] transition-colors hover:underline focus-visible:underline focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40',
)
const PRIMARY = cn(TEXT_ACTION, 'text-white underline')
const SECONDARY = cn(TEXT_ACTION, 'text-white/70 hover:text-white')

/**
 * Questions customers asked, grouped by meaning. The creator answers a group once and every
 * agent (chat, voice, tour) can use that answer from then on.
 */
export function QuestionGroupsView({ groups, general }: Props) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [showHidden, setShowHidden] = useState(false)
  const visible = groups.filter((group) => showHidden || group.status !== 'IGNORED')
  const hiddenCount = groups.length - groups.filter((group) => group.status !== 'IGNORED').length
  const open = groups.filter((group) => group.status === 'OPEN' && group.askedCount > 0).length

  const run = (action: () => ReturnType<typeof refreshQuestionsNow>, fallback: string) =>
    startTransition(
      guardAction(async () => {
        const result = await action()
        if (result.ok) {
          toast.success(result.message ?? fallback)
          router.refresh()
        } else toast.error(result.error)
      }),
    )

  return (
    <div className="space-y-5 text-white">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-white/20 pb-4">
        <p className="max-w-lg text-sm text-white/80">
          {groups.length === 0
            ? 'No questions yet. They appear after customers chat with your AI, and are grouped every Monday.'
            : `${open} not answered yet. Answer once and your chat, voice and tour assistants use it.`}
        </p>
        <div className="flex items-center gap-6">
          {hiddenCount > 0 ? (
            <button type="button" className={SECONDARY} onClick={() => setShowHidden((value) => !value)}>
              {showHidden ? 'Hide hidden' : `Show hidden (${hiddenCount})`}
            </button>
          ) : null}
          <button type="button" className={PRIMARY} disabled={pending} onClick={() => run(() => refreshQuestionsNow(), 'Questions updated')}>
            {pending ? 'Grouping…' : 'Group questions now'}
          </button>
        </div>
      </div>

      <ul className="space-y-3">
        {visible.map((group) => (
          <QuestionGroupCard key={group.id} group={group} general={general} pending={pending} run={run} />
        ))}
      </ul>
    </div>
  )
}

function QuestionGroupCard({
  group,
  general,
  pending,
  run,
}: {
  group: QuestionGroupView
  general: boolean
  pending: boolean
  run: (action: () => ReturnType<typeof refreshQuestionsNow>, fallback: string) => void
}) {
  const [editing, setEditing] = useState(group.status !== 'ANSWERED')
  const [answer, setAnswer] = useState(group.answer ?? '')
  const newProjectHref = `/projects?new=1&title=${encodeURIComponent(group.label)}`

  return (
    <li className={cn('space-y-4 rounded-2xl bg-black/40 p-5 backdrop-blur-md', group.status === 'IGNORED' && 'opacity-60')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          {/* Labels and examples stay exactly as customers wrote them (Bangla included). */}
          <h3 className="text-lg leading-tight font-semibold tracking-[-0.02em] text-pretty">{group.label}</h3>
          <p className={cn(MONO_LABEL, 'text-[11px] text-white/65')}>
            Asked {group.askedCount} {group.askedCount === 1 ? 'time' : 'times'}
            {group.wentQuietCount > 0 ? ` · ${group.wentQuietCount} went quiet after the answer` : ''}
          </p>
        </div>
        <span className={cn(MONO_LABEL, 'text-[11px]', group.status === 'ANSWERED' ? 'text-emerald-300' : 'text-white/65')}>
          {STATUS_LABEL[group.status]}
        </span>
      </div>

      {group.examples.length > 0 ? (
        <ul className="space-y-1 border-l-2 border-white/25 pl-3 text-sm text-white/75">
          {group.examples.map((example) => (
            <li key={example}>“{example}”</li>
          ))}
        </ul>
      ) : null}

      {editing ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (!answer.trim()) {
              toast.error('Write an answer first.')
              return
            }
            run(() => answerQuestionGroup({ id: group.id, answer }), 'Answer saved. Your assistants will use it.')
            setEditing(false)
          }}
        >
          <Textarea
            value={answer}
            onChange={(event) => setAnswer(event.target.value)}
            placeholder="Your answer, the way you would say it to a customer"
            rows={3}
            maxLength={2000}
            aria-label={`Answer to ${group.label}`}
            className="border-white/15 bg-black/30 text-white placeholder:text-white/40 focus-visible:border-white/40"
          />
          <div className="flex flex-wrap gap-6">
            <button type="submit" className={PRIMARY} disabled={pending}>
              Save answer
            </button>
            {group.status === 'ANSWERED' ? (
              <button type="button" className={SECONDARY} onClick={() => setEditing(false)}>
                Cancel
              </button>
            ) : null}
          </div>
        </form>
      ) : (
        <div className="space-y-3">
          <p className="rounded-lg bg-white/10 p-3 text-sm whitespace-pre-wrap">{group.answer}</p>
          <button type="button" className={SECONDARY} onClick={() => setEditing(true)}>
            Edit answer
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-6 border-t border-white/15 pt-3">
        {group.status === 'IGNORED' ? (
          <button
            type="button"
            className={SECONDARY}
            disabled={pending}
            onClick={() => run(() => setQuestionGroupHidden({ id: group.id, hidden: false }), 'Shown again')}
          >
            Show again
          </button>
        ) : (
          <button type="button" className={SECONDARY} disabled={pending} onClick={() => run(() => setQuestionGroupHidden({ id: group.id, hidden: true }), 'Hidden')}>
            Hide
          </button>
        )}
        {general ? (
          <Link href={newProjectHref} className={SECONDARY}>
            Make it a new project
          </Link>
        ) : null}
      </div>
    </li>
  )
}
