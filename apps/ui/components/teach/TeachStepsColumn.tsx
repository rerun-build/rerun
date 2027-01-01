'use client'

import { hasValue } from '@rerun/contracts'
import { AnimatedList, AnimatedListItem, Appear } from '@rerun/ui/motion'
import { ScrollFade } from '@rerun/ui/primitives'
import { StepTransition } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'

import { StepLine } from '@/components/teach/StepLine'
import type { TeachReviewProps } from '@/components/teach/TeachReviewDialog'
import { ValueToken } from '@/components/teach/ValueToken'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

// The steps are written beside the screen as they are done, and the same column is where
// they are gone through once the person stops.
export function TeachStepsColumn({ recording, saving = false, name, onNameChange, steps, changing, onToggle, onSave, onAgain }: TeachReviewProps & { recording: boolean; saving?: boolean }) {
    const t = useTranslations('desktop.teach')
    return (
        <>
            <div className="shrink-0 border-b border-border p-3">
                <StepTransition stepKey={recording ? 'recording' : 'review'} direction={1} variant="header">
                    {recording ? (
                        <p className="flex h-8 items-center text-sm font-medium">{steps.length === 0 ? t('start') : t('steps', { count: steps.length })}</p>
                    ) : (
                        <div className="flex flex-col gap-2">
                            <Input aria-label={t('name')} hideRequired value={name} onChange={event => onNameChange(event.target.value)} />
                            <p className="text-xs text-muted-foreground">{t(steps.length === 0 ? 'nothing' : 'pick')}</p>
                        </div>
                    )}
                </StepTransition>
            </div>
            <ScrollFade className="min-h-0 flex-1" pinBottom={recording}>
                <AnimatedList as="ol" className="flex flex-col gap-3 p-3">
                    {steps.map((step, index) => (
                        <AnimatedListItem key={step.id}>
                            <StepLine step={step} index={index}>
                                {!recording && hasValue(step) ? <ValueToken field={step.target} value={step.value} changes={changing.has(step.id)} onToggle={() => onToggle(step.id)} /> : undefined}
                            </StepLine>
                        </AnimatedListItem>
                    ))}
                </AnimatedList>
            </ScrollFade>
            <Appear preset="rise" show={!recording} className="flex shrink-0 gap-2 border-t border-border p-3">
                <Button size="sm" variant="outline" className="flex-1" disabled={saving} onClick={onAgain}>
                    {t('again')}
                </Button>
                <Button size="sm" className="flex-1" disabled={saving || steps.length === 0 || !name.trim()} onClick={onSave}>
                    {t('save')}
                </Button>
            </Appear>
        </>
    )
}
