'use client'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { CalendarIcon, ListTodoIcon, Trash2Icon } from '@/lib/icons'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { ConfirmEntry, PlannerFailure } from './PlannerControls'
import { draftFor, hasChanges, type Entry } from './entries'
import type { Planner } from './usePlanner'
import { AssigneeField, type Assignees } from './Assignees'

export type Appointment = { original: Entry | null; kind: 'task' | 'event'; day: string | null }

export function PlannerDialog({ item, planner, team, onClose }: {
    item: Appointment
    team: Assignees
    planner: Planner
    onClose: (savedDay?: string | null) => void
}) {
    const t = useTranslations('workspace.planner')
    const common = useTranslations('common')
    const remove = useTranslations('dialogs.confirm')
    const { pending, failure, commit } = planner
    const { kind, original, day } = item
    const [editor, setEditor] = useState(() => draftFor(original, day))
    const [confirm, setConfirm] = useState<'discard' | 'delete' | null>(null)

    function requestLeave() {
        if (pending) return
        if (hasChanges(editor, day)) setConfirm('discard')
        else onClose()
    }

    async function save() {
        const fields = { ...editor.fields, title: editor.fields.title.trim() }
        if (pending || !fields.title) return
        const saved = await commit(original ? { action: 'update', entry: original, fields } : { action: 'create', kind, fields })
        if (saved) onClose(fields.day)
    }

    return (
        <Dialog open onOpenChange={open => !open && requestLeave()} dismissible={!pending}>
            <DialogContent className="sm:max-w-md">
                <DialogHeaderBar
                    icon={kind === 'event' ? CalendarIcon : ListTodoIcon}
                    title={original ? t(kind) : t(kind === 'event' ? 'newEvent' : 'newTask')}
                    description={t('shared')}
                />
                <PlannerFailure failure={failure} />
                <form className="flex min-h-0 flex-col gap-4" onSubmit={event => { event.preventDefault(); void save() }}>
                    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-1 pb-4">
                        <Input
                            id="planner-title"
                            autoFocus
                            required
                            maxLength={200}
                            label={t('name')}
                            value={editor.fields.title}
                            disabled={pending}
                            onChange={event => setEditor({ ...editor, fields: { ...editor.fields, title: event.target.value } })}
                        />
                        <Input
                            id="planner-day"
                            type="date"
                            className="dark:scheme-dark"
                            min="0001-01-01"
                            max="9999-12-31"
                            label={kind === 'task' ? t('due') : t('date')}
                            required={kind === 'event'}
                            optional={kind !== 'event'}
                            value={editor.fields.day ?? ''}
                            disabled={pending}
                            onChange={event => setEditor({ ...editor, fields: { ...editor.fields, day: event.target.value || null } })}
                        />
                        {kind === 'task' && (
                            <AssigneeField
                                team={team}
                                value={editor.fields.assignee_id}
                                disabled={pending}
                                onChange={assignee_id => {
                                    planner.clearFailure()
                                    setEditor({ ...editor, fields: { ...editor.fields, assignee_id } })
                                }}
                            />
                        )}
                        <Textarea
                            id="planner-body"
                            optional
                            maxLength={20000}
                            label={t('details')}
                            className="min-h-24"
                            value={editor.fields.body}
                            disabled={pending}
                            onChange={event => setEditor({ ...editor, fields: { ...editor.fields, body: event.target.value } })}
                        />
                    </div>
                    <DialogFooter>
                        {original && (
                            <Button type="button" variant="ghost" disabled={pending} className="text-destructive sm:me-auto" onClick={() => setConfirm('delete')}>
                                <Trash2Icon className="size-4" />
                                {remove('confirm')}
                            </Button>
                        )}
                        <Button type="button" variant="outline" disabled={pending} onClick={() => requestLeave()}>{common('cancel')}</Button>
                        <Button type="submit" disabled={pending || !editor.fields.title.trim() || (kind === 'event' && !editor.fields.day)}>{common('save')}</Button>
                    </DialogFooter>
                </form>
                <ConfirmEntry
                    action={confirm}
                    name={original?.title || editor.fields.title || t(kind)}
                    pending={pending}
                    onCancel={() => setConfirm(null)}
                    onConfirm={async () => {
                        if (confirm === 'delete' && original && !await commit({ action: 'delete', entry: original })) {
                            setConfirm(null)
                            return
                        }
                        onClose()
                    }}
                />
            </DialogContent>
        </Dialog>
    )
}
