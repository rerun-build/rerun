'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { Group } from '@/components/connections/AiProvidersPanel'
import { DefaultModelPicker, pickKey } from '@/components/connections/DefaultModelPicker'
import { AddSlot, SourceAvatar } from '@/components/connections/SourceBits'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { PanelList } from '@/components/ui/panel-list'
import { PanelRow, PanelToggle } from '@/components/ui/panel-row'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { enabledModels, isModelEnabled, isUsable, modelName, type RerunCredit } from '@/lib/engine/ai-sources'
import type { BoxBackupModels, BoxConnection, BoxDefault } from '@/lib/engine/types'
import { cn } from '@/lib/utils'
import { ChevronDownIcon, ChevronUpIcon, PlusIcon, XIcon } from '@/lib/icons'
import { MAX_BOX_BACKUPS, RERUN_CONNECTION_ID } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import type { ComponentProps } from 'react'

type BackupsGroupProps = {
    connections: BoxConnection[]
    backups: BoxBackupModels
    current: BoxDefault
    credit: RerunCredit
    onChange: (next: BoxBackupModels) => void
    // Set for a member: everything stays in place, disabled, with this reason.
    readOnlyReason?: string
}

type LastResortSwitch = { checked: boolean; onChange: (on: boolean) => void; disabledReason?: string }

// Where a run goes when its subscription hits its usage limit or its model fails, in the order the owner set. The Rerun
// credit comes after all of them, in a section of its own, behind a switch off until someone turns it on.
export function BackupsGroup({ connections, backups, current, credit, onChange, readOnlyReason }: BackupsGroupProps) {
    const t = useTranslations('connections')
    const { name: brandName } = useBrand()
    const list = backups.backups
    const taken = new Set([pickKey(current), ...list.map(pickKey)])
    const addDisabledReason = readOnlyReason ?? (list.length >= MAX_BOX_BACKUPS ? t('panel.backups.full', { max: MAX_BOX_BACKUPS }) : backupModelsLeft(connections, credit, taken) ? undefined : t('panel.backups.noneLeft'))
    const lastResort = useLastResortSwitch({ connections, backups, credit, onChange, readOnlyReason })

    const write = (next: Partial<BoxBackupModels>) => onChange({ ...backups, ...next })
    const move = (index: number, by: -1 | 1) => write({ backups: swapBackups(list, index, by) })

    const addTile = <AddBackupTile disabledReason={addDisabledReason} />
    const addSlot = addDisabledReason ? (
        <TooltipDisabledReason reason={addDisabledReason} className="flex w-full">
            {addTile}
        </TooltipDisabledReason>
    ) : (
        <DefaultModelPicker connections={connections} exclude={taken} withoutRerun credit={credit} onPick={pick => write({ backups: [...list, pick] })}>
            {addTile}
        </DefaultModelPicker>
    )

    return (
        <>
            <Group title={t('panel.groups.backups')}>
                {list.length > 0 && (
                    <PanelList>
                        {list.map((backup, index) => {
                            const source = connections.find(c => c.id === backup.connectionId)
                            const ready = !!source && isUsable(source, credit) && isModelEnabled(source, backup.model)
                            const name = modelName(backup.connectionId, backup.model, brandName, connections)
                            return (
                                <PanelRow
                                    key={pickKey(backup)}
                                    leading={<SourceAvatar provider={source?.provider ?? 'rerun'} />}
                                    title={name}
                                    description={t(ready ? 'panel.backups.rank' : 'panel.backups.rankNotReady', { rank: index + 1, source: source?.name ?? backup.connectionId })}
                                    actions={
                                        <>
                                            <RowButton label={t('panel.backups.moveUp', { model: name })} readOnlyReason={readOnlyReason} disabled={index === 0} onClick={() => move(index, -1)}>
                                                <ChevronUpIcon className="size-3.5" />
                                            </RowButton>
                                            <RowButton label={t('panel.backups.moveDown', { model: name })} readOnlyReason={readOnlyReason} disabled={index === list.length - 1} onClick={() => move(index, 1)}>
                                                <ChevronDownIcon className="size-3.5" />
                                            </RowButton>
                                            <RowButton label={t('panel.backups.remove', { model: name })} readOnlyReason={readOnlyReason} onClick={() => write({ backups: list.filter((_, at) => at !== index) })}>
                                                <XIcon className="size-3.5" />
                                            </RowButton>
                                        </>
                                    }
                                />
                            )
                        })}
                    </PanelList>
                )}
                {addSlot}
            </Group>
            {lastResort && (
                <Group title={t('panel.groups.lastResort')}>
                    <PanelToggle leading={<SourceAvatar provider="rerun" />} title={t('panel.backups.credit.title')} description={t('panel.backups.credit.description')} checked={lastResort.checked} disabledReason={lastResort.disabledReason} onCheckedChange={lastResort.onChange} />
                </Group>
            )}
        </>
    )
}

// A dashed slot where the next backup goes, between the chain and the Rerun credit that closes it.
function AddBackupTile({ disabledReason, ...props }: ComponentProps<'button'> & { disabledReason?: string }) {
    const t = useTranslations('connections')
    return (
        <AddSlot disabled={!!disabledReason} {...props} className={cn('disabled:hover:bg-transparent', props.className)}>
            <Icon size="md" icon={PlusIcon} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-sm font-medium">{t('panel.backups.add')}</span>
                <span className="truncate text-xs text-muted-foreground">{t('panel.backups.addHint')}</span>
            </span>
        </AddSlot>
    )
}

// The Rerun credit's last-resort switch, absent when an organization gave the workspace no credit to fall back on, or closed them.
function useLastResortSwitch({ connections, backups, credit, onChange, readOnlyReason }: Pick<BackupsGroupProps, 'connections' | 'backups' | 'credit' | 'onChange' | 'readOnlyReason'>): LastResortSwitch | undefined {
    const tShared = useTranslations('agent.modelsShared')
    const hasCredit = connections.some(c => c.id === RERUN_CONNECTION_ID) && !credit.closed && !(credit.managed && credit.none && !backups.rerunCreditLastResort)
    if (!hasCredit) return undefined
    return {
        checked: backups.rerunCreditLastResort,
        onChange: on => onChange({ ...backups, rerunCreditLastResort: on }),
        disabledReason: readOnlyReason ?? (credit.none && !backups.rerunCreditLastResort ? tShared('creditNotIncluded') : undefined),
    }
}

// Whether a usable connection still serves a model that neither the chain nor the main model takes.
export function backupModelsLeft(connections: BoxConnection[], credit: RerunCredit, taken: ReadonlySet<string>): boolean {
    return connections.some(c => c.id !== RERUN_CONNECTION_ID && isUsable(c, credit) && enabledModels(c).some(model => !taken.has(pickKey({ connectionId: c.id, model: model.id }))))
}

export function swapBackups(list: readonly BoxDefault[], index: number, by: -1 | 1): BoxDefault[] {
    const next = [...list]
    ;[next[index], next[index + by]] = [next[index + by], next[index]]
    return next
}

export function RowButton({ label, readOnlyReason, disabled, ...props }: ComponentProps<typeof Button> & { label: string; readOnlyReason?: string }) {
    return (
        <TooltipDisabledReason reason={readOnlyReason}>
            <Button size="icon-xs" variant="ghost" aria-label={label} disabled={disabled || !!readOnlyReason} {...props} />
        </TooltipDisabledReason>
    )
}
