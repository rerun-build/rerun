'use client'

import { hasValue } from '@rerun/contracts'
import { Stripes } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { Fragment } from 'react'

import type { TeachReviewProps } from '@/components/teach/TeachReviewDialog'
import { ValueToken } from '@/components/teach/ValueToken'
import { Button } from '@/components/ui/button'
import { EditableName } from '@/components/ui/editable-name'
import { Icon } from '@/components/ui/icon'
import { PanelDeleteButton } from '@/components/ui/panel-editor'
import { ChevronRightIcon, GraduationCapIcon, LockIcon } from '@/lib/icons'

// The trace a demonstration leaves in the chat: the task on one trail read like a sentence, its values
// pressed in place. Still to be saved when the person left the screen without doing it, ready to run after.
export function TeachReviewCard({ name, onNameChange, steps, changing, onToggle, onSave, onAgain, onDelete, onRun, saved, saving = false, running = false, deleting = false }: TeachReviewProps & { onDelete: () => void; onRun: () => void; saved: boolean; saving?: boolean; running?: boolean; deleting?: boolean }) {
    const t = useTranslations('desktop.teach')
    const busy = saving || running || deleting
    return (
        <div className="relative w-full overflow-hidden rounded-xl border border-border bg-card p-3">
            <Stripes fade="bottom" />
            <div className="relative flex flex-col gap-3">
                <div className="flex items-center gap-2.5">
                    <Icon size="sm" icon={GraduationCapIcon} />
                    <div className="flex min-w-0 flex-1 flex-col text-sm font-medium">
                        <EditableName name={name} onRename={onNameChange} label={t('name')} />
                        {!saved && <span className="text-xs font-normal text-muted-foreground">{t('pick')}</span>}
                    </div>
                </div>
                <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5 text-xs">
                    {steps.map((step, index) => (
                        <Fragment key={step.id}>
                            {index > 0 && <ChevronRightIcon className="size-3 text-muted-foreground/50 rtl:rotate-180" />}
                            <span className={hasValue(step) ? 'text-muted-foreground' : 'font-medium'}>{step.target}</span>
                            {step.kind === 'secret' && <LockIcon className="size-3 text-muted-foreground" aria-label={t('notKept')} />}
                            {hasValue(step) && <ValueToken field={step.target} value={step.value} changes={changing.has(step.id)} onToggle={() => onToggle(step.id)} disabled={busy} />}
                        </Fragment>
                    ))}
                </p>
                <div className="flex flex-wrap justify-end gap-1">
                    <PanelDeleteButton size="icon-xs" label={t('delete')} busy={deleting} disabled={busy} onClick={onDelete} confirmTitle={t('deleteConfirm', { name })} confirmDescription={t('deleteDescription')} className="me-auto" />
                    <Button size="xs" variant="ghost" disabled={busy} onClick={onAgain}>
                        {t('again')}
                    </Button>
                    {saved ? (
                        <Button size="xs" variant="outline" loading={running} disabled={busy} onClick={onRun}>
                            {t('run')}
                        </Button>
                    ) : (
                        <Button size="xs" loading={saving} disabled={busy || steps.length === 0} onClick={onSave}>
                            {t('save')}
                        </Button>
                    )}
                </div>
            </div>
        </div>
    )
}
