'use client'

import type { TaughtTask } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { TaughtTaskRow } from '@/components/teach/TaughtTaskRow'
import { TeachDialog } from '@/components/teach/TeachDialog'
import { TeachReviewDialog } from '@/components/teach/TeachReviewDialog'
import { useDeleteTask } from '@/components/teach/useDeleteTask'
import { useRunTask } from '@/components/teach/useRunTask'
import { useTeachReview } from '@/components/teach/useTeachReview'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { useDesktopStore } from '@/stores/desktop.store'

// The tasks a coworker was shown, among its skills: one opens to be changed, or runs in a conversation of its own.
export function TaughtTaskSection({ agentId, tasks }: { agentId: string; tasks: TaughtTask[] }) {
    const t = useTranslations('desktop.teach')
    const { run, dialog } = useRunTask({ agentId, sessionId: null })
    const [edited, setEdited] = useState<string | null>(null)
    const [editing, setEditing] = useState(false)
    const task = tasks.find(item => item.slug === edited)
    return (
        <PanelSection label={t('tasks')}>
            <PanelList>
                {tasks.map(item => {
                    const version = item.saved ?? item.draft
                    if (!version) return null
                    return (
                        <TaughtTaskRow
                            key={item.slug}
                            name={item.name}
                            steps={version.steps}
                            changing={new Set(version.changing)}
                            onOpen={() => {
                                setEdited(item.slug)
                                setEditing(true)
                            }}
                            onRun={item.saved ? () => run(item) : undefined}
                        />
                    )
                })}
            </PanelList>
            <TeachDialog open={editing && !!task} onClose={() => setEditing(false)}>
                {task && <TaskEditor key={task.slug} agentId={agentId} task={task} onDone={() => setEditing(false)} />}
            </TeachDialog>
            {dialog}
        </PanelSection>
    )
}

function TaskEditor({ agentId, task, onDone }: { agentId: string; task: TaughtTask; onDone: () => void }) {
    const review = useTeachReview(agentId, task)
    const { deleting, remove } = useDeleteTask(agentId)
    const openTeach = useDesktopStore(s => s.openTeach)
    return (
        <TeachReviewDialog
            {...review}
            deleting={deleting}
            onSave={() => void review.save().then(saved => saved && onDone())}
            onAgain={() => {
                onDone()
                openTeach(agentId, { again: task.slug })
            }}
            onDelete={() => void remove(task.slug).then(gone => gone && onDone())}
        />
    )
}
