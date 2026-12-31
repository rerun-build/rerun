'use client'

import { StepperBar, StepTransition } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { XIcon } from '@/lib/icons'

import { TourFloat, TourLayer } from './TourLayer'
import { TourRing } from './TourRing'
import { TOUR_STEPS } from './tour-steps'
import type { TourRun } from './useTour'
import { useTourRect } from './useTourRect'

/** One stop of the tour: the place it shows, lit, and a card beside it. */
export function TourStop({ tour, zoom }: { tour: TourRun; zoom: number }) {
    const t = useTranslations('workspaceView.tour')
    const { step, index, direction, next, back, leave } = tour
    const rect = useTourRect(step.shown)
    if (!rect) return null
    return (
        <TourLayer>
            <TourRing rect={rect} />
            <TourFloat rect={rect} side={step.side} zoom={zoom}>
                <div role="dialog" aria-label={t('label')} className="w-80 overflow-hidden rounded-xl bg-popover p-4 text-popover-foreground shadow-lg ring-1 ring-foreground/10">
                    <div className="flex items-center gap-3">
                        <StepperBar count={TOUR_STEPS.length} current={index} className="flex-1" />
                        <Button variant="ghost" size="icon-xs" aria-label={t('leave')} onClick={leave} className="-me-1 text-muted-foreground">
                            <XIcon />
                        </Button>
                    </div>
                    <StepTransition stepKey={step.id} direction={direction} className="mt-3">
                        <h2 className="text-base font-medium text-balance">{t(`steps.${step.id}.title`)}</h2>
                        <p className="mt-1 text-sm text-pretty text-muted-foreground">{t(`steps.${step.id}.line`)}</p>
                    </StepTransition>
                    <div className="mt-4 flex items-center justify-end gap-2">
                        {index > 0 && (
                            <Button variant="ghost" size="sm" onClick={back}>
                                {t('back')}
                            </Button>
                        )}
                        <Button size="sm" onClick={next} autoFocus>
                            {t(index === TOUR_STEPS.length - 1 ? 'finish' : 'next')}
                        </Button>
                    </div>
                </div>
            </TourFloat>
        </TourLayer>
    )
}
