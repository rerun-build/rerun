'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { AddButton } from '@/components/connections/AiProvidersPanel'
import { RowButton, backupModelsLeft, swapBackups } from '@/components/connections/BackupsGroup'
import { DefaultModelPicker, pickKey } from '@/components/connections/DefaultModelPicker'
import { SourceAvatar } from '@/components/connections/SourceBits'
import { Button } from '@/components/ui/button'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { isModelEnabled, isUsable, modelName, type RerunCredit } from '@/lib/engine/ai-sources'
import type { BoxBackupModels, BoxConnection, BoxDefault } from '@/lib/engine/types'
import { ChevronRightIcon, ChevronDownIcon, ChevronUpIcon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { MAX_BOX_BACKUPS } from '@rerun/contracts'
import { Badge, PanelSection } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

export type CoworkerBackupsProps = {
    connections: BoxConnection[]
    // The workspace's chain and its Rerun credit switch, which a coworker never overrides.
    workspace: BoxBackupModels
    // `null` follows the workspace's chain.
    own: BoxDefault[] | null
    // The model the coworker runs on, never one of its own backups.
    main: BoxDefault
    credit: RerunCredit
    onChange: (next: BoxDefault[] | null) => void
    // Left out for whoever cannot edit the workspace chain: only an admin reaches AI providers.
    onOpenWorkspaceChain?: () => void
    readOnlyReason?: string
    // False where the screen around it already carries the title.
    titled?: boolean
}

// The whole way a run takes, from the coworker's own model down to the Rerun credit, as one path.
export function CoworkerBackups({ connections, workspace, own, main, credit, onChange, onOpenWorkspaceChain, readOnlyReason, titled = true }: CoworkerBackupsProps) {
    const t = useTranslations('agent.coworkerBackups')
    const { name: brandName } = useBrand()
    const mainName = modelName(main.connectionId, main.model, brandName, connections)
    const follows = own === null
    const chain = own ?? workspace.backups
    const mainSource = connections.find(c => c.id === main.connectionId)
    const taken = new Set([pickKey(main), ...chain.map(pickKey)])
    const addReason = readOnlyReason ?? (chain.length >= MAX_BOX_BACKUPS ? t('path.full', { max: MAX_BOX_BACKUPS }) : backupModelsLeft(connections, credit, taken) ? undefined : t('path.noneLeft'))
    const move = (index: number, by: -1 | 1) => onChange(swapBackups(chain, index, by))

    const path = (
        <>
            <ol className="flex flex-col">
                <PathStep provider={mainSource?.provider ?? 'rerun'} title={mainName} description={t('path.main')} />
                {chain.map((step, index) => {
                    const source = connections.find(c => c.id === step.connectionId)
                    const ready = !!source && isUsable(source, credit) && isModelEnabled(source, step.model)
                    const name = modelName(step.connectionId, step.model, brandName, connections)
                    return (
                        <PathStep
                            key={pickKey(step)}
                            provider={source?.provider ?? 'rerun'}
                            title={name}
                            description={ready ? t('path.via', { source: source?.name ?? step.connectionId }) : t('path.notReady', { source: source?.name ?? step.connectionId })}
                            muted={follows || !ready}
                            actions={
                                follows ? undefined : (
                                    <>
                                        <RowButton label={t('path.moveUp', { model: name })} readOnlyReason={readOnlyReason} disabled={index === 0} onClick={() => move(index, -1)}>
                                            <ChevronUpIcon className="size-3.5" />
                                        </RowButton>
                                        <RowButton label={t('path.moveDown', { model: name })} readOnlyReason={readOnlyReason} disabled={index === chain.length - 1} onClick={() => move(index, 1)}>
                                            <ChevronDownIcon className="size-3.5" />
                                        </RowButton>
                                        <RowButton label={t('path.remove', { model: name })} readOnlyReason={readOnlyReason} onClick={() => onChange(chain.filter((_, at) => at !== index))}>
                                            <XIcon className="size-3.5" />
                                        </RowButton>
                                    </>
                                )
                            }
                        />
                    )
                })}
                {chain.length === 0 && <li className="ms-[13px] border-s border-dashed border-muted-foreground/40 ps-5 pb-3 text-xs text-muted-foreground">{t('path.noBackup')}</li>}
                {workspace.rerunCreditLastResort && !credit.closed && <PathStep provider="rerun" title={t('path.credit', { brand: brandName })} description={t('path.creditNote')} muted last />}
            </ol>
            <div className="flex flex-wrap items-center gap-2">
                {follows ? (
                    <>
                        <TooltipDisabledReason reason={readOnlyReason}>
                            <Button size="xs" variant="secondary" disabled={!!readOnlyReason} onClick={() => onChange(withoutMain(workspace.backups, main))}>
                                {t('path.customize')}
                            </Button>
                        </TooltipDisabledReason>
                        {onOpenWorkspaceChain && (
                            <Button variant="link" size="xs" className="px-0" onClick={onOpenWorkspaceChain}>
                                {t('editWorkspace')}
                                <ChevronRightIcon className="size-3" />
                            </Button>
                        )}
                    </>
                ) : (
                    <>
                        {addReason ? (
                            <TooltipDisabledReason reason={addReason}>
                                <AddButton label={t('path.add')} disabled />
                            </TooltipDisabledReason>
                        ) : (
                            <DefaultModelPicker connections={connections} exclude={taken} withoutRerun credit={credit} onPick={pick => onChange([...chain, pick])}>
                                <AddButton label={t('path.add')} />
                            </DefaultModelPicker>
                        )}
                        <TooltipDisabledReason reason={readOnlyReason}>
                            <Button size="xs" variant="ghost" disabled={!!readOnlyReason} onClick={() => onChange(null)}>
                                {t('path.reset')}
                            </Button>
                        </TooltipDisabledReason>
                    </>
                )}
            </div>
        </>
    )

    if (!titled) return <div className="flex flex-col gap-3">{path}</div>
    return (
        <PanelSection
            label={t('path.title', { model: mainName })}
            aside={
                <Badge size="xs" tone={follows ? 'neutral' : 'brand'}>
                    {follows ? t('workspaceChain') : t('ownChain')}
                </Badge>
            }
        >
            {path}
        </PanelSection>
    )
}

function PathStep({ provider, title, description, actions, muted = false, last = false }: { provider: string; title: string; description: string; actions?: ReactNode; muted?: boolean; last?: boolean }) {
    return (
        <li className="relative flex items-center gap-3 pb-3 last:pb-0">
            {!last && <span aria-hidden className="absolute start-[13px] top-7 bottom-0 border-s border-dashed border-muted-foreground/40" />}
            <SourceAvatar provider={provider} size="sm" />
            <div className={cn('flex min-w-0 flex-1 flex-col', muted && 'opacity-70')}>
                <span className="truncate text-sm font-medium">{title}</span>
                <span className="truncate text-xs text-muted-foreground">{description}</span>
            </div>
            {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
        </li>
    )
}

// Copied from the workspace as a start, without the coworker's own model: it cannot back itself up.
function withoutMain(chain: BoxDefault[], main: BoxDefault): BoxDefault[] {
    return chain.filter(step => pickKey(step) !== pickKey(main))
}
