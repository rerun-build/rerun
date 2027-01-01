'use client'

import { useTranslations } from 'next-intl'

import type { TaskConversation } from '@/components/teach/task-conversation'
import { TeachReviewCard } from '@/components/teach/TeachReviewCard'
import { useDeleteTask } from '@/components/teach/useDeleteTask'
import { useRunTask } from '@/components/teach/useRunTask'
import { useTeachReview } from '@/components/teach/useTeachReview'
import { Icon } from '@/components/ui/icon'
import { ReadError } from '@/components/ui/read-error'
import { Skeleton } from '@/components/ui/skeleton'
import { useTaughtTask } from '@/hooks/useTaughtTasks'
import { GraduationCapIcon } from '@/lib/icons'
import { useDesktopStore } from '@/stores/desktop.store'

// The card a demonstration leaves in the conversation: the task as it stands now, not as it was that day.
export function ShownTaskCard({ conversation, slug }: { conversation: TaskConversation; slug: string }) {
    const { agentId, sessionId } = conversation
    const tErrors = useTranslations('errors')
    const { data: task, error, retry } = useTaughtTask(agentId, slug)
    const review = useTeachReview(agentId, task ?? null)
    const { run, running, dialog } = useRunTask(conversation)
    const { deleting, remove } = useDeleteTask(agentId)
    const openTeach = useDesktopStore(s => s.openTeach)

    if (task === undefined) return error ? <ReadError error={error} onRetry={retry} /> : <ShownTaskSkeleton />
    if (task === null) {
        return (
            <div className="flex w-full items-center gap-2.5 rounded-xl border border-border bg-card p-3 text-sm text-muted-foreground">
                <Icon size="sm" icon={GraduationCapIcon} />
                {tErrors('taughtTaskGone')}
            </div>
        )
    }

    const saved = !task.draft
    return (
        <>
            <TeachReviewCard
                name={review.name}
                onNameChange={saved ? name => void review.saveNow({ name }) : review.onNameChange}
                steps={review.steps}
                changing={review.changing}
                onToggle={saved ? id => void review.saveNow({ toggle: id }) : review.onToggle}
                onSave={() => void review.save()}
                onAgain={() => openTeach(agentId, { again: slug, ...(sessionId ? { sessionId } : {}) })}
                onDelete={() => void remove(slug)}
                onRun={() => run(task)}
                saved={saved}
                saving={review.saving}
                running={running}
                deleting={deleting}
            />
            {dialog}
        </>
    )
}

function ShownTaskSkeleton() {
    return (
        <div aria-hidden className="flex w-full flex-col gap-3 rounded-xl border border-border bg-card p-3">
            <div className="flex items-center gap-2.5">
                <Skeleton className="size-7 rounded-lg" />
                <Skeleton className="h-4 w-36" />
            </div>
            <div className="flex flex-wrap gap-1.5">
                <Skeleton className="h-7 w-28" />
                <Skeleton className="h-7 w-20" />
                <Skeleton className="h-7 w-32" />
            </div>
            <div className="flex justify-end gap-1">
                <Skeleton className="h-6 w-20" />
                <Skeleton className="h-6 w-14" />
            </div>
        </div>
    )
}
