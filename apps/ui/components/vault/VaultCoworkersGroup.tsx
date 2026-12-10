'use client'

import { CoworkerFace } from '@rerun/ui/inbox'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { VaultListing } from '@rerun/contracts'

import { Group } from '@/components/connections/AiProvidersPanel'
import { PANEL_CARD } from '@/components/ui/panel-row'
import { Switch } from '@/components/ui/switch'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { useBoardStore } from '@/stores/board.store'
import { vaultBoxGroups, type VaultBoxGroup } from './vault-boxes'

// What a tall dialog shows of the whole list, every Box together: past it, a face is only drawn once
// scrolled to, since a hundred of them drawn at once freeze the opening.
const FACES_DRAWN_AT_ONCE = 12
const FACE_SIZE = 32

type VaultListedCoworker = VaultListing['coworkers'][number]

type Props = {
    coworkers: VaultListedCoworker[]
    isOn: (coworker: VaultListedCoworker) => boolean
    onToggle: (coworker: VaultListedCoworker, on: boolean) => void
    // A Box's switch: every coworker of it given the account, or every one of them losing it.
    onToggleMany: (coworkers: VaultListedCoworker[], on: boolean) => void
    everyone: boolean
    everyoneReason?: string
    onEveryone?: (on: boolean) => void
    hiddenCoworkers: number
    busy: boolean
}

// Who uses an entry: everyone at once, then the Chief of Staff and the coworkers outside a Box, then
// each Box under a header whose switch gives the account to all its coworkers.
export function VaultCoworkersGroup({ coworkers, isOn, onToggle, onToggleMany, everyone, everyoneReason, onEveryone, hiddenCoworkers, busy }: Props) {
    const t = useTranslations('vault')
    const tAgent = useTranslations('agent')
    const { first, boxes, drawnAtOnce } = useArranged(coworkers)
    const has = (coworker: VaultListedCoworker) => everyone || isOn(coworker)

    const tile = (coworker: VaultListedCoworker) => {
        const reason = coworker.canManage ? undefined : t('reasons.manageBox')
        const on = has(coworker)
        return (
            <TooltipDisabledReason key={coworker.id} reason={reason} className="flex w-full">
                <label className={cn(PANEL_CARD, 'flex w-full items-center gap-2.5 bg-background p-2.5')}>
                    {drawnAtOnce.has(coworker.id) ? <CoworkerFace agentId={coworker.id} size={FACE_SIZE} /> : <FaceOnceSeen agentId={coworker.id} />}
                    <span className={cn('min-w-0 flex-1 truncate text-sm', on ? 'font-medium text-foreground' : 'text-muted-foreground')}>{coworker.name}</span>
                    <Switch checked={on} disabled={!!reason || everyone || busy} aria-label={coworker.name} onCheckedChange={next => onToggle(coworker, next)} />
                </label>
            </TooltipDisabledReason>
        )
    }
    const grid = (members: VaultListedCoworker[]) => <div className="grid gap-2 @md:grid-cols-2">{members.map(tile)}</div>

    const box = (group: VaultBoxGroup<VaultListedCoworker>) => {
        const name = group.name || tAgent('untitledBox')
        const manageable = group.coworkers.filter(coworker => coworker.canManage)
        const held = group.coworkers.filter(has).length
        return (
            <section key={group.id} className="space-y-2">
                <div className="flex items-center gap-3 px-2.5">
                    <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{name}</span>
                        <span className="block truncate text-xs text-muted-foreground">{t('detail.boxHolders', { count: held, total: group.coworkers.length })}</span>
                    </span>
                    <TooltipDisabledReason reason={manageable.length === 0 ? t('reasons.manageBox') : undefined}>
                        <Switch
                            checked={held === group.coworkers.length}
                            disabled={everyone || busy || manageable.length === 0}
                            aria-label={t('detail.wholeBox', { box: name })}
                            onCheckedChange={on => onToggleMany(manageable.filter(coworker => isOn(coworker) !== on), on)}
                        />
                    </TooltipDisabledReason>
                </div>
                {grid(group.coworkers)}
            </section>
        )
    }

    return (
        <Group title={t('detail.coworkers')}>
            <div className="@container space-y-5">
                <TooltipDisabledReason reason={everyoneReason} className="flex w-full">
                    <label className={cn(PANEL_CARD, 'flex w-full items-center gap-3 p-3')}>
                        <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium">{t('detail.everyone')}</span>
                            <span className="block text-xs text-muted-foreground">{t('detail.everyoneHint')}</span>
                        </span>
                        <Switch checked={everyone} disabled={!!everyoneReason || busy} aria-label={t('detail.everyone')} onCheckedChange={onEveryone} />
                    </label>
                </TooltipDisabledReason>
                {coworkers.length === 0 && <p className="px-1 text-xs text-muted-foreground">{t('detail.noCoworkers')}</p>}
                {first.length > 0 && grid(first)}
                {boxes.map(box)}
                {hiddenCoworkers > 0 && <p className="px-1 text-xs text-muted-foreground">{t('detail.hiddenCoworkers', { count: hiddenCoworkers })}</p>}
            </div>
        </Group>
    )
}

// The Chief of Staff and the coworkers outside a Box first, without a header, then the Boxes.
function useArranged(coworkers: VaultListedCoworker[]) {
    const agents = useBoardStore(s => s.agents)
    const spaces = useBoardStore(s => s.spaces)
    return useMemo(() => {
        const { chief, groups, loose } = vaultBoxGroups(coworkers, agents, spaces)
        const first = [...(chief ? [chief] : []), ...loose]
        const listed = [...first, ...groups.flatMap(group => group.coworkers)]
        return { first, boxes: groups, drawnAtOnce: new Set(listed.slice(0, FACES_DRAWN_AT_ONCE).map(coworker => coworker.id)) }
    }, [coworkers, agents, spaces])
}

function FaceOnceSeen({ agentId }: { agentId: string }) {
    const ref = useRef<HTMLSpanElement>(null)
    const [seen, setSeen] = useState(false)

    useEffect(() => {
        const element = ref.current
        if (!element) return
        const observer = new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting) setSeen(true)
        })
        observer.observe(element)
        return () => observer.disconnect()
    }, [])

    if (seen) return <CoworkerFace agentId={agentId} size={FACE_SIZE} />
    return <span ref={ref} aria-hidden className="shrink-0" style={{ width: FACE_SIZE, height: FACE_SIZE }} />
}
