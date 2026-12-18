'use client'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { PanelDialogContent } from '@/components/dialogs/PanelDialogContent'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ReadError } from '@/components/ui/read-error'
import { SkeletonRows } from '@/components/ui/skeleton'
import { FileTextIcon, ListTodoIcon, UsersIcon, XIcon } from '@/lib/icons'
import type { WorkspacePageKey } from '@/stores/board/focus.slice'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { Notes } from './Notes'
import { ConfirmEntry } from './PlannerControls'
import { PlannerList } from './PlannerList'
import { hasChanges, type Entry } from './entries'
import { usePlanner } from './usePlanner'
import type { Notebook } from './useWorkspacePage'

type Props = {
    workspaceId: number
    page: Exclude<WorkspacePageKey, 'map'>
    onPage: (page: WorkspacePageKey | null) => void
    inline: boolean
    notebook: Notebook
}

export function WorkspacePages({ workspaceId, page, onPage, inline, notebook }: Props) {
    const t = useTranslations('workspace.planner')
    const ui = useTranslations('ui')
    const planner = usePlanner(workspaceId)
    const { read } = planner
    const [replacing, setReplacing] = useState<Entry | null>(null)
    const [date, setDate] = useState(() => new Date())
    const [view, setView] = useState<'tasks' | 'calendar'>('tasks')
    const Icon = page === 'planner' ? ListTodoIcon : FileTextIcon
    const title = t(page === 'planner' ? 'title' : 'notes')

    function openNote(note: Entry, discard = false) {
        const { draft } = notebook.getState()
        if (draft && draft.original?.id !== note.id && hasChanges(draft) && !discard) {
            setReplacing(note)
            return
        }
        notebook.setState({ selected: note.id, draft: draft?.original?.id === note.id ? draft : null })
        setReplacing(null)
        onPage('notes')
    }

    const content = (
        <div className="@container/page flex min-h-0 min-w-0 flex-1 flex-col">
            {read.error ? (
                <ReadError error={read.error} onRetry={read.retry} className="m-4 w-auto" />
            ) : !read.data ? (
                <SkeletonRows className="p-4" />
            ) : page === 'planner' ? (
                <PlannerList entries={read.data} planner={planner} date={date} onDate={setDate} onNote={openNote} view={view} onView={setView} />
            ) : (
                <Notes
                    entries={read.data}
                    planner={planner}
                    notebook={notebook}
                    onDay={day => {
                        setDate(new Date(day + 'T12:00'))
                        setView('calendar')
                        onPage('planner')
                    }}
                />
            )}
            <ConfirmEntry
                action={replacing ? 'discard' : null}
                name={notebook.getState().draft?.fields.title || t('note')}
                pending={planner.pending}
                onCancel={() => setReplacing(null)}
                onConfirm={() => replacing && openNote(replacing, true)}
            />
        </div>
    )

    // The board and phone have no persistent rail. Keep the native workspace menu and sheet there.
    if (!inline) {
        return (
            <Dialog open onOpenChange={open => !open && onPage(null)}>
                <PanelDialogContent className="max-sm:h-[95dvh] sm:h-[90dvh] sm:max-w-6xl">
                    <DialogHeaderBar icon={Icon} title={title} description={t('shared')} />
                    {content}
                </PanelDialogContent>
            </Dialog>
        )
    }

    return (
        <section aria-label={title} className="@container/work flex min-h-0 min-w-0 flex-1 flex-col bg-background">
            <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
                <Icon className="size-4" />
                <h1 className="truncate text-sm font-semibold">{title}</h1>
                <span className="ms-auto flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" title={t('shared')}>
                    <UsersIcon className="size-3.5 shrink-0" />
                    <span className="hidden truncate @sm/work:inline">{t('shared')}</span>
                </span>
                <Button variant="ghost" size="icon-sm" aria-label={ui('close')} onClick={() => onPage(null)}>
                    <XIcon className="size-4" />
                </Button>
            </header>
            {content}
        </section>
    )
}
