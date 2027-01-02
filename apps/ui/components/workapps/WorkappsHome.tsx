'use client'

import { AnimatedList, AnimatedListItem } from '@rerun/ui/motion'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { BRAND_BAND_COLORS, ShaderBand } from '@/components/ui/shader-band'
import { PlusIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { WorkappIcon } from './WorkappIcon'
import type { Workapp } from './types'

type WorkappsHomeProps = {
    workapps: Workapp[]
    onOpen: (slug: string) => void
    onNew: () => void
    // `phone`: the sizes of a phone's home screen, four icons a row.
    size?: 'desktop' | 'phone'
    className?: string
}

/** Every Workapp of the workspace as a home screen: an icon and a name each, the way a phone lays out its apps. */
export function WorkappsHome({ workapps, onOpen, onNew, size = 'desktop', className }: WorkappsHomeProps) {
    const t = useTranslations('workapps')
    const phone = size === 'phone'
    if (workapps.length === 0) return <WorkappsEmpty onNew={onNew} className={className} />
    return (
        <div className={cn('flex min-h-0 flex-1 flex-col', phone ? 'gap-5 px-4 pt-3' : 'gap-6 px-8 pt-6', className)}>
            <header className="flex items-center gap-2">
                <h1 className={cn('min-w-0 flex-1 truncate font-medium', phone ? 'text-[28px] leading-8 font-semibold' : 'text-lg')}>{t('label')}</h1>
                <Button size={phone ? 'icon' : 'sm'} variant={phone ? 'ghost' : 'outline'} aria-label={t('new')} onClick={onNew}>
                    <PlusIcon />
                    {!phone && t('new')}
                </Button>
            </header>
            <AnimatedList as="ul" className={cn('grid content-start', phone ? 'grid-cols-4 gap-x-1 gap-y-5' : 'grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-x-2 gap-y-4')}>
                {workapps.map(workapp => (
                    <AnimatedListItem as="li" key={workapp.slug}>
                        <button type="button" onClick={() => onOpen(workapp.slug)} className="flex w-full flex-col items-center gap-2 rounded-2xl px-1 py-3 transition-colors duration-(--motion-fast) ease-standard hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none">
                            <WorkappIcon workapp={workapp} size={phone ? 'lg' : 'xl'} />
                            <span className={cn('line-clamp-2 max-w-full text-center leading-4 text-foreground', phone ? 'text-[13px]' : 'text-sm')}>{workapp.name}</span>
                        </button>
                    </AnimatedListItem>
                ))}
            </AnimatedList>
        </div>
    )
}

function WorkappsEmpty({ onNew, className }: { onNew: () => void; className?: string }) {
    const t = useTranslations('workapps')
    return (
        <div className={cn('flex min-h-0 flex-1 items-center justify-center p-6', className)}>
            <div className="relative isolate flex w-full max-w-sm flex-col items-center gap-4 overflow-hidden rounded-2xl bg-card px-6 pt-28 pb-6 text-center ring-1 ring-border/60">
                <ShaderBand colors={BRAND_BAND_COLORS} className="bottom-auto h-32" />
                <p className="text-sm font-medium">{t('empty.title')}</p>
                <Button size="sm" onClick={onNew}>
                    {t('empty.action')}
                </Button>
            </div>
        </div>
    )
}
