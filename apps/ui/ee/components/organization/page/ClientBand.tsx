'use client'

import { CoworkerFace } from '@rerun/ui/inbox'
import { BuddyLooksProvider, type BuddyLook } from '@rerun/ui/iso-grid'
import { useTranslations } from 'next-intl'
import { useMemo, type CSSProperties } from 'react'

import { cn } from '@/lib/utils'

import { isOpenable, type ConsoleWorkspace } from '../types'

const CREW_SHOWN = 3
const FACE_SIZE = 56
const NAME_TAG = 'iso-buddy-label flex h-5 max-w-24 items-center rounded-md px-1.5 text-[0.6875rem] leading-none font-medium'

export function clientBandStyle({ coworkers }: Pick<ConsoleWorkspace, 'coworkers'>): CSSProperties {
    const color = coworkers[0]?.look?.color
    return { background: color ? `color-mix(in oklab, ${color} 14%, var(--muted))` : 'var(--muted)' }
}

// The coworkers of a client standing on the band of its card, asleep while they do not work. A narrow card shows two of
// them and counts the rest: its card is the `@container`.
export function ClientCrew({ workspace }: { workspace: Pick<ConsoleWorkspace, 'coworkers' | 'coworkerCount' | 'status'> }) {
    const t = useTranslations('organization.crew')
    const { coworkers, coworkerCount, status } = workspace
    const looks = useMemo(() => new Map<string, BuddyLook>(coworkers.flatMap(({ id, look }) => (look ? [[id, look] as const] : []))), [coworkers])
    const shown = coworkers.slice(0, CREW_SHOWN)
    if (shown.length === 0) return <span className="m-auto text-xs text-muted-foreground">{t('none')}</span>
    const asleep = !isOpenable(status) || status === 'outOfCredit'
    const beyond = (count: number, className: string) => count > 0 && <li className={cn('flex-col items-center self-stretch pb-6', className)}><span className={cn(NAME_TAG, 'mt-auto tabular-nums')}>+{count}</span></li>
    return (
        <BuddyLooksProvider looks={looks}>
            <ul aria-label={t('coworkers', { count: coworkerCount })} className="flex items-end justify-center gap-2 px-3">
                {shown.map(({ id, name, status: activity }, index) => (
                    <li key={id} className={cn('min-w-0 flex-col items-center gap-1.5', index === CREW_SHOWN - 1 ? 'hidden @2xs:flex' : 'flex')}>
                        <span className={NAME_TAG}>
                            <span className="truncate">{name}</span>
                        </span>
                        <span className="translate-y-2">
                            <CoworkerFace agentId={id} size={FACE_SIZE} mood={asleep || activity === 'offline' ? 'asleep' : activity} />
                        </span>
                    </li>
                ))}
                {beyond(coworkerCount - (CREW_SHOWN - 1), 'flex @2xs:hidden')}
                {beyond(coworkerCount - CREW_SHOWN, 'hidden @2xs:flex')}
            </ul>
        </BuddyLooksProvider>
    )
}
