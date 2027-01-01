'use client'

import { hasValue, type TaughtStep } from '@rerun/contracts'
import { ScrollFade } from '@rerun/ui/primitives'
import { AnimatedSize } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'
import { useId, useState } from 'react'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { StepLine } from '@/components/teach/StepLine'
import type { ChangingSteps } from '@/components/teach/taught-step'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { PanelDeleteButton } from '@/components/ui/panel-editor'
import { PanelList } from '@/components/ui/panel-list'
import { PanelToggle } from '@/components/ui/panel-row'
import { ChevronRightIcon, GraduationCapIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

export type TeachReviewProps = {
    name: string
    onNameChange: (name: string) => void
    steps: TaughtStep[]
    changing: ChangingSteps
    onToggle: (id: string) => void
    onSave: () => void
    onAgain: () => void
}

// A saved task opened again from the skills: one switch per value, the steps folded under them.
export function TeachReviewDialog({ name, onNameChange, steps, changing, onToggle, onSave, onAgain, saving = false, deleting = false, onDelete }: TeachReviewProps & { saving?: boolean; deleting?: boolean; onDelete: () => void }) {
    const t = useTranslations('desktop.teach')
    const nameId = useId()
    const [open, setOpen] = useState(false)
    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <DialogHeaderBar icon={GraduationCapIcon} title={t('question')} />
            {steps.length === 0 ? (
                <EmptyState icon={GraduationCapIcon} title={t('nothing')} />
            ) : (
                <ScrollFade className="min-h-0 flex-1" contentClassName="flex flex-col gap-4 p-4">
                    <Input id={nameId} label={t('name')} hideRequired value={name} onChange={event => onNameChange(event.target.value)} />
                    <PanelList className="shrink-0">
                        {steps.filter(hasValue).map(step => (
                            <PanelToggle key={step.id} title={step.target} description={step.value} checked={changing.has(step.id)} onCheckedChange={() => onToggle(step.id)} />
                        ))}
                    </PanelList>
                    <div>
                        <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)} className="-ms-2">
                            <ChevronRightIcon className={cn('size-3.5 transition-transform ease-standard duration-(--motion-fast)', open && 'rotate-90')} />
                            {t('steps', { count: steps.length })}
                        </Button>
                        <AnimatedSize>
                            {open && (
                                <ol className="flex flex-col gap-2 pt-2">
                                    {steps.map((step, index) => (
                                        <StepLine key={step.id} step={step} index={index} />
                                    ))}
                                </ol>
                            )}
                        </AnimatedSize>
                    </div>
                </ScrollFade>
            )}
            <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border p-4">
                <PanelDeleteButton label={t('delete')} busy={deleting} disabled={saving} onClick={onDelete} confirmTitle={t('deleteConfirm', { name })} confirmDescription={t('deleteDescription')} className="me-auto size-9" />
                <Button variant="outline" disabled={saving || deleting} onClick={onAgain}>
                    {t('again')}
                </Button>
                <Button loading={saving} disabled={deleting || steps.length === 0 || !name.trim()} onClick={onSave}>
                    {t('save')}
                </Button>
            </div>
        </div>
    )
}
