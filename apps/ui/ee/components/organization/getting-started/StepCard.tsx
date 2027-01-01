import { GlassStatus, GlowFrame, GlowLabel, Spinner } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import type { SetupStep } from '@/ee/lib/organizations/setup'
import { cn } from '@/lib/utils'

import { WHITE_CARD } from '../page/ConsolePage'

export type StepCopy = { title: string; line: string; cta: string; href: string; tag?: string }

type StepCardProps = {
    step: SetupStep
    number: number
    copy: StepCopy
    picture: ReactNode
    // The step to do now carries the only violet button of the screen.
    current: boolean
    onOpen: () => void
}

export function StepCard({ step, number, copy, picture, current, onOpen }: StepCardProps) {
    const done = step.state === 'done'
    return (
        <article className={cn(WHITE_CARD, 'flex w-full min-w-0 flex-col overflow-hidden', done && 'bg-muted/40 shadow-none dark:bg-muted/20')}>
            <div className={cn('relative flex h-36 items-center justify-center bg-muted/50', done && 'opacity-60')}>
                <span className="absolute start-3 top-3 flex size-8 items-center justify-center rounded-lg bg-background text-sm font-medium tabular-nums shadow-sm ring-1 ring-border">{number}</span>
                {copy.tag && <span className="absolute end-3 top-3 rounded-full bg-foreground px-2.5 py-1 text-xs font-medium text-background">{copy.tag}</span>}
                {done ? <GlassStatus size="xl" /> : picture}
            </div>
            <div className="flex flex-1 flex-col gap-1.5 p-5">
                <h2 className={cn('text-base font-semibold tracking-[-0.01em]', done && 'text-muted-foreground')}>{copy.title}</h2>
                <p className="text-sm text-pretty text-muted-foreground">{copy.line}</p>
                <div className="mt-auto pt-4">
                    <StepAction step={step} copy={copy} current={current} onOpen={onOpen} />
                </div>
            </div>
        </article>
    )
}

function StepAction({ step: { state }, copy: { cta, href }, current, onOpen }: Pick<StepCardProps, 'step' | 'copy' | 'current' | 'onOpen'>) {
    const t = useTranslations('organization.gettingStarted')
    const small = (label: string) => (
        <Button variant="outline" className="h-9 rounded-full px-4" asChild>
            <Link href={href} onClick={onOpen}>
                {label}
            </Link>
        </Button>
    )
    const wide = (label: string) => (
        <Button variant="outline" className="h-auto min-h-11 w-full rounded-full px-3 py-1.5 text-center leading-tight text-balance whitespace-normal" asChild>
            <Link href={href} onClick={onOpen}>
                {label}
            </Link>
        </Button>
    )
    if (state === 'done')
        return (
            <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <p className="flex items-center gap-2 text-sm font-medium text-success">
                    <GlassStatus size="md" />
                    {t('done')}
                </p>
                {small(t('edit'))}
            </div>
        )
    if (state === 'skipped')
        return (
            <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <p className="text-sm font-medium text-muted-foreground">{t('skipped')}</p>
                {small(cta)}
            </div>
        )
    if (state === 'waiting')
        return (
            <div className="flex flex-col gap-3">
                <p className="flex items-start gap-2 text-sm text-pretty text-warning">
                    <Spinner className="mt-0.5 size-4 shrink-0" />
                    {t('domainChecking')}
                </p>
                {wide(t('seeProgress'))}
            </div>
        )
    if (!current) return wide(cta)
    return (
        <div className="@container/glow">
            <GlowFrame fill>
                <Link href={href} onClick={onOpen} className="gt-button">
                    <GlowLabel>{cta}</GlowLabel>
                </Link>
            </GlowFrame>
        </div>
    )
}
