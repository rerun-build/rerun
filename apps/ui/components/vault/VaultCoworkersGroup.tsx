'use client'

import { CoworkerFace } from '@rerun/ui/inbox'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { VaultListing } from '@rerun/contracts'

import { Group } from '@/components/connections/AiProvidersPanel'
import { PanelGrid, PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelToggle } from '@/components/ui/panel-row'
import { Switch } from '@/components/ui/switch'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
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

    const tile = (coworker: VaultListedCoworker) => <PanelToggle key={coworker.id} leading={drawnAtOnce.has(coworker.id) ? <CoworkerFace agentId={coworker.id} size={FACE_SIZE} /> : <FaceOnceSeen agentId={coworker.id} />} title={coworker.name} checked={has(coworker)} disabled={everyone || busy} disabledReason={coworker.canManage ? undefined : t('reasons.manageBox')} onCheckedChange={next => onToggle(coworker, next)} />
    const grid = (members: VaultListedCoworker[]) => <PanelGrid>{members.map(tile)}</PanelGrid>

    const box = (group: VaultBoxGroup<VaultListedCoworker>) => {
        const name = group.name || tAgent('untitledBox')
        const manageable = group.coworkers.filter(coworker => coworker.canManage)
        const held = group.coworkers.filter(has).length
        return (
            <PanelSection
                key={group.id}
                label={name}
                description={t('detail.boxHolders', { count: held, total: group.coworkers.length })}
                aside={
                    <TooltipDisabledReason reason={manageable.length === 0 ? t('reasons.manageBox') : undefined}>
                        <Switch
                            checked={held === group.coworkers.length}
                            disabled={everyone || busy || manageable.length === 0}
                            aria-label={t('detail.wholeBox', { box: name })}
                            onCheckedChange={on => onToggleMany(manageable.filter(coworker => isOn(coworker) !== on), on)}
                        />
                    </TooltipDisabledReason>
                }
            >
                {grid(group.coworkers)}
            </PanelSection>
        )
    }

    return (
        <Group title={t('detail.coworkers')}>
            <div className="space-y-5">
                <PanelList>
                    <PanelToggle title={t('detail.everyone')} description={t('detail.everyoneHint')} checked={everyone} disabled={busy} disabledReason={everyoneReason} onCheckedChange={on => onEveryone?.(on)} />
                </PanelList>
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
