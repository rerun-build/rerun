'use client'

import { WHITE_LABEL_MIN_WORKSPACES, WHITE_LABEL_SELF_SERVE_MAX, WHITE_LABEL_SLIDER_MAX, WHITE_LABEL_TIERS, tieredWorkspaceCents, whiteLabelSliderPosition, whiteLabelSliderStep, whiteLabelTier, whiteLabelWorkspaceCents, type WhiteLabelStripeTier } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { useCurrency } from '@rerun/ui/forms'
import { useLocale, useTranslations } from 'next-intl'
import { Slider } from 'radix-ui'
import type { CSSProperties } from 'react'

import { CountFlow } from '@/ee/components/dialogs/billing/parts'
import { usePriceText } from '@/hooks/usePriceText'
import { MinusIcon, PlusIcon } from '@/lib/icons'
import { landingUrl } from '@/lib/site'
import { cn } from '@/lib/utils'

const LAST = WHITE_LABEL_TIERS.length - 1

const STEP_BUTTON =
    'flex size-10 items-center justify-center rounded-full border border-border text-foreground outline-none transition-[background-color,opacity] duration-(--motion-fast) ease-standard focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-30 [@media(hover:hover)]:[&:not(:disabled)]:hover:bg-accent'

type WorkspacesPickerProps = {
    id: string
    question: string
    workspaces: number
    // A plan already paid for: the count it may not go under, and the tiers of the price it subscribed on, null when
    // Stripe did not tell them. Without it, the prices of today.
    paid?: { min: number; tiers: WhiteLabelStripeTier[] | null }
    onChange: (count: number) => void
}

// How many client workspaces, as on rerun.build/white-label: the count in large, one more or one less, and a bar whose
// stops are the price tiers, each with its price per workspace under it.
export function WorkspacesPicker({ id, question, workspaces, paid, onChange }: WorkspacesPickerProps) {
    const t = useTranslations('organization.start')
    const locale = useLocale()
    const { currency } = useCurrency()
    const money = usePriceText()
    const tier = whiteLabelTier(workspaces)
    const min = paid?.min ?? WHITE_LABEL_MIN_WORKSPACES
    const set = (count: number) => onChange(Math.min(WHITE_LABEL_SELF_SERVE_MAX, Math.max(min, count)))
    const eachCents = (stop: (typeof WHITE_LABEL_TIERS)[number]) => (paid ? paid.tiers && tieredWorkspaceCents(paid.tiers, stop.from) : whiteLabelWorkspaceCents(stop.from, currency))
    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-end justify-between gap-4">
                <div className="flex min-w-0 flex-col gap-1.5">
                    <label htmlFor={id} className="text-sm font-medium text-muted-foreground">
                        {question}
                    </label>
                    <p className="text-[2.5rem] leading-none font-semibold tracking-[-0.045em] tabular-nums">
                        <CountFlow value={workspaces} />
                        {!paid && workspaces >= WHITE_LABEL_SELF_SERVE_MAX && '+'}
                    </p>
                </div>
                <div className="flex shrink-0 gap-2">
                    <button type="button" aria-label={t('fewer')} disabled={workspaces <= min} onClick={() => set(workspaces - 1)} className={STEP_BUTTON}>
                        <MinusIcon className="size-4" />
                    </button>
                    <button type="button" aria-label={t('more')} disabled={workspaces >= WHITE_LABEL_SELF_SERVE_MAX} onClick={() => set(workspaces + 1)} className={STEP_BUTTON}>
                        <PlusIcon className="size-4" />
                    </button>
                </div>
            </div>
            <div dir="ltr" className="relative pb-12 [--thumb:1.5rem]">
                <Slider.Root
                    dir="ltr"
                    min={0}
                    max={WHITE_LABEL_SLIDER_MAX}
                    step={1}
                    value={[whiteLabelSliderPosition(workspaces)]}
                    onValueChange={([position = 0]) => set(whiteLabelSliderStep(position, workspaces))}
                    className="relative flex h-(--thumb) touch-none items-center select-none"
                >
                    <Slider.Track className="relative h-1.5 grow overflow-hidden rounded-full bg-foreground/10">
                        <Slider.Range className="absolute h-full rounded-full bg-brand" />
                    </Slider.Track>
                    <Slider.Thumb
                        id={id}
                        aria-label={question}
                        aria-valuetext={t('workspacesValue', { count: workspaces })}
                        className="block size-(--thumb) cursor-grab rounded-full border border-foreground/15 bg-white shadow-[0_6px_18px_-6px_rgb(0_0_0/0.45)] outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing"
                    />
                </Slider.Root>
                <ol aria-hidden className="absolute inset-x-[calc(var(--thumb)/2)] top-[calc(var(--thumb)+0.25rem)]">
                    {WHITE_LABEL_TIERS.map((stop, index) => {
                        const on = stop === tier
                        const cents = eachCents(stop)
                        return (
                            <li key={stop.from} className="absolute top-0 left-[calc(var(--at)*100%)] -translate-x-1/2" style={{ '--at': index / LAST } as CSSProperties}>
                                <button type="button" tabIndex={-1} onClick={() => set(stop.from)} className="group flex flex-col items-center gap-0.5 px-1">
                                    <span className={cn('mb-0.5 h-1.5 w-px transition-colors duration-(--motion-fast) ease-standard', workspaces >= stop.from ? 'bg-brand' : 'bg-foreground/15')} />
                                    <span className={cn('text-xs tabular-nums sm:text-[0.8125rem]', on ? 'text-foreground' : 'text-muted-foreground')}>
                                        {formatNumber(stop.from, locale)}
                                        {index === LAST && '+'}
                                    </span>
                                    {cents !== null && (
                                        <span className={cn('text-[0.6875rem] tabular-nums transition-colors duration-(--motion-fast) ease-standard group-hover:text-foreground sm:text-xs', on ? 'font-semibold text-brand-text' : 'text-muted-foreground/70')}>
                                            {money(cents)}
                                        </span>
                                    )}
                                </button>
                            </li>
                        )
                    })}
                </ol>
            </div>
            {tier === WHITE_LABEL_TIERS[LAST] && (
                <p className="text-xs text-muted-foreground">
                    {t.rich('moreThanMax', {
                        max: WHITE_LABEL_SELF_SERVE_MAX,
                        call: chunks => (
                            <a href={landingUrl('/white-label')} target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-4">
                                {chunks}
                            </a>
                        ),
                    })}
                </p>
            )}
        </div>
    )
}
