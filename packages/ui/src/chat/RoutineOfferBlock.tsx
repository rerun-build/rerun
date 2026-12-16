'use client'

import { Button, GlassStatus, Icon, Stripes } from '../primitives'
import { cn } from '../cn'
import { TooltipDisabledReason } from '../primitives/tooltip'
import { CalendarClockIcon } from '../icons'
import { useKitTranslations } from '../locale'

export type RoutineOfferState = 'offered' | 'creating' | 'created'

export type RoutineOfferBlockProps = {
    agentName: string
    state: RoutineOfferState
    onAccept?: () => void
    onDismiss?: () => void
    // Why this viewer cannot make the routine: the card still shows, its buttons disabled.
    decisionDisabledReason?: string
    onOpenRoutine?: () => void
    className?: string
}

/**
 * Pinned above the composer after a coworker's first real mission of a trial: the same job, every
 * morning, in one click. Once made, the same card says so and opens the routine.
 */
export function RoutineOfferBlock({ agentName, state, onAccept, onDismiss, decisionDisabledReason, onOpenRoutine, className }: RoutineOfferBlockProps) {
    const t = useKitTranslations()
    const created = state === 'created'

    return (
        <div className={cn('relative overflow-hidden rounded-lg border border-border bg-card p-3', className)}>
            <Stripes fade="bottom" />
            <div className="relative flex items-center gap-3 text-sm">
                <Icon size="sm" icon={CalendarClockIcon} />
                <div className="min-w-0 flex-1">
                    <span className="block font-medium text-balance">{created ? t('chat.routineOffer.created') : t('chat.routineOffer.title', { name: agentName })}</span>
                    {!created && <span className="block text-xs text-muted-foreground text-pretty">{t('chat.routineOffer.text')}</span>}
                </div>
                {created && (
                    <>
                        <GlassStatus size="md" />
                        {onOpenRoutine && (
                            <Button size="xs" variant="ghost" onClick={onOpenRoutine}>
                                {t('chat.routineOffer.view')}
                            </Button>
                        )}
                    </>
                )}
            </div>
            {/* On a line of their own: the card sits in a chat column that can be much narrower than the screen. */}
            {!created && (
                <div className="relative mt-2 flex justify-end">
                    <TooltipDisabledReason reason={decisionDisabledReason}>
                        <div className="flex flex-wrap items-center justify-end gap-1">
                            <Button size="xs" variant="ghost" disabled={!!decisionDisabledReason || state === 'creating'} onClick={onDismiss}>
                                {t('chat.routineOffer.notNow')}
                            </Button>
                            <Button size="xs" disabled={!!decisionDisabledReason} loading={state === 'creating'} onClick={onAccept}>
                                {t('chat.routineOffer.accept')}
                            </Button>
                        </div>
                    </TooltipDisabledReason>
                </div>
            )}
        </div>
    )
}
