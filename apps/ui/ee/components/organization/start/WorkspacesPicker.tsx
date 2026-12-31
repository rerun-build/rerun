'use client'

import { WHITE_LABEL_MIN_WORKSPACES, WHITE_LABEL_SELF_SERVE_MAX, WHITE_LABEL_SLIDER_MAX, WHITE_LABEL_TIERS, whiteLabelSliderPosition, whiteLabelSliderStep, whiteLabelTier, whiteLabelWorkspaceCents } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { useCurrency } from '@rerun/ui/forms'
import { useLocale, useTranslations } from 'next-intl'
import { Slider } from 'radix-ui'
import type { CSSProperties } from 'react'

import { Button } from '@/components/ui/button'
import { CountFlow } from '@/ee/components/dialogs/billing/parts'
import { usePriceText } from '@/hooks/usePriceText'
import { MinusIcon, PlusIcon } from '@/lib/icons'
import { landingUrl } from '@/lib/site'
import { cn } from '@/lib/utils'

const LAST = WHITE_LABEL_TIERS.length - 1

// How many client workspaces: the count in large, one more or one less on each side, and a bar whose
// stops are the price tiers, each with its price per workspace under it.
export function WorkspacesPicker({ id, workspaces, onChange }: { id: string; workspaces: number; onChange: (count: number) => void }) {
    const t = useTranslations('organization.start')
    const locale = useLocale()
    const { currency } = useCurrency()
    const money = usePriceText()
    const tier = whiteLabelTier(workspaces)
    const set = (count: number) => onChange(Math.min(WHITE_LABEL_SELF_SERVE_MAX, Math.max(WHITE_LABEL_MIN_WORKSPACES, count)))
    return (
        <div className="space-y-4">
            <div className="flex items-center gap-3">
                <Button type="button" variant="outline" size="icon" aria-label={t('fewer')} disabled={workspaces <= WHITE_LABEL_MIN_WORKSPACES} onClick={() => set(workspaces - 1)}>
                    <MinusIcon />
                </Button>
                <div className="min-w-16 text-center text-4xl font-medium tracking-tight tabular-nums">
                    <CountFlow value={workspaces} />
                </div>
                <Button type="button" variant="outline" size="icon" aria-label={t('more')} disabled={workspaces >= WHITE_LABEL_SELF_SERVE_MAX} onClick={() => set(workspaces + 1)}>
                    <PlusIcon />
                </Button>
            </div>
            <div dir="ltr" className="relative pb-11 [--thumb:1.25rem]">
                <Slider.Root
                    dir="ltr"
                    min={0}
                    max={WHITE_LABEL_SLIDER_MAX}
                    step={1}
                    value={[whiteLabelSliderPosition(workspaces)]}
                    onValueChange={([position = 0]) => set(whiteLabelSliderStep(position, workspaces))}
                    className="relative flex h-(--thumb) touch-none items-center select-none"
                >
                    <Slider.Track className="relative h-1.5 grow overflow-hidden rounded-full bg-muted">
                        <Slider.Range className="absolute h-full rounded-full bg-brand" />
                    </Slider.Track>
                    <Slider.Thumb id={id} aria-label={t('workspaces')} aria-valuetext={t('workspacesValue', { count: workspaces })} className="block size-(--thumb) cursor-grab rounded-full border border-border bg-background shadow-sm ring-brand/30 transition-transform focus-visible:ring-4 focus-visible:outline-none active:scale-110 active:cursor-grabbing" />
                </Slider.Root>
                <ol aria-hidden className="absolute inset-x-[calc(var(--thumb)/2)] top-[calc(var(--thumb)+0.25rem)]">
                    {WHITE_LABEL_TIERS.map((stop, index) => (
                        <li key={stop.from} className="absolute top-0 -translate-x-1/2" style={{ left: `${(index / LAST) * 100}%` } as CSSProperties}>
                            <button type="button" tabIndex={-1} onClick={() => set(stop.from)} className="group flex flex-col items-center gap-0.5 px-1">
                                <span className={cn('mb-0.5 h-1.5 w-px', workspaces >= stop.from ? 'bg-brand' : 'bg-border')} />
                                <span className={cn('text-xs tabular-nums', stop === tier ? 'text-foreground' : 'text-muted-foreground')}>{formatNumber(stop.from, locale)}</span>
                                <span className={cn('text-[11px] tabular-nums transition-colors group-hover:text-foreground', stop === tier ? 'font-medium text-brand-text' : 'text-muted-foreground/70')}>{money(whiteLabelWorkspaceCents(stop.from, currency))}</span>
                            </button>
                        </li>
                    ))}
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
