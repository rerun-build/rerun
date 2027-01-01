'use client'

import { hasValue, type TaughtStep } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import type { ChangingSteps } from '@/components/teach/taught-step'
import { Button } from '@/components/ui/button'
import { PanelRow } from '@/components/ui/panel-row'
import { GraduationCapIcon } from '@/lib/icons'

// A task the coworker was shown, in the list of its skills. One nobody went through yet does not run.
export function TaughtTaskRow({ name, steps, changing, onOpen, onRun }: { name: string; steps: TaughtStep[]; changing: ChangingSteps; onOpen: () => void; onRun?: () => void }) {
    const t = useTranslations('desktop.teach')
    const fields = steps.filter(step => hasValue(step) && changing.has(step.id)).map(step => step.target)
    return (
        <PanelRow
            icon={GraduationCapIcon}
            title={name}
            description={fields.length > 0 ? t('changes', { fields: fields.join(', ') }) : t('always')}
            onClick={onOpen}
            actions={
                onRun && (
                    <Button
                        size="sm"
                        variant="outline"
                        onClick={event => {
                            event.stopPropagation()
                            onRun()
                        }}
                    >
                        {t('run')}
                    </Button>
                )
            }
        />
    )
}
