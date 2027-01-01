'use client'

import type { AiLevel, OpenRouterModel, OrganizationModelKey } from '@rerun/contracts'

import { ModelLogo } from '@/components/usage/usage-directory'
import { ProviderIcon } from '@/lib/engine/provider-icons'

import { useEntryText } from '../model-catalog'
import { modelIdOf, payersOf, useModelName, useSourceName } from './level-models'

export function PayerMark({ keyId, className = 'size-3.5' }: { keyId: string | null; className?: string }) {
    return <ProviderIcon provider={keyId === null ? 'rerun' : 'openrouter'} className={className} />
}

export function PayerTile({ levels }: { levels: AiLevel[] }) {
    return (
        <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background ring-1 ring-border max-sm:hidden">
            <PayerMark keyId={levels[0]?.keyId ?? null} className="size-4" />
        </span>
    )
}

export function PayersLine({ levels, keys }: { levels: AiLevel[]; keys: OrganizationModelKey[] }) {
    const sourceName = useSourceName(keys)
    return (
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {payersOf(levels).map(keyId => (
                <span key={keyId ?? 'credits'} className="inline-flex min-w-0 items-center gap-1.5">
                    <PayerMark keyId={keyId} />
                    <span className="truncate">{sourceName(keyId)}</span>
                </span>
            ))}
        </span>
    )
}

type LevelChipsProps = { levels: AiLevel[]; keys: OrganizationModelKey[]; openRouterModels: OpenRouterModel[] }

// A level says who pays for it only where the profile mixes several.
export function LevelChips({ levels, keys, openRouterModels }: LevelChipsProps) {
    const textOf = useEntryText()
    const modelName = useModelName(openRouterModels)
    const sourceName = useSourceName(keys)
    const mixed = payersOf(levels).length > 1
    return (
        <span className="mt-1.5 flex min-w-0 flex-wrap gap-1.5">
            {levels.map(level => {
                const model = modelIdOf(level)
                return (
                    <span key={level.id} title={textOf(level).description || undefined} className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-md bg-background py-1 ps-1.5 pe-2 text-xs ring-1 ring-border/70">
                        <ModelLogo model={model} small />
                        <span className="truncate font-medium">{textOf(level).name}</span>
                        <span className="truncate text-muted-foreground">{modelName(model)}</span>
                        {mixed && (
                            <span role="img" aria-label={sourceName(level.keyId)} title={sourceName(level.keyId)} className="flex shrink-0 items-center opacity-70">
                                <PayerMark keyId={level.keyId} className="size-3" />
                            </span>
                        )}
                    </span>
                )
            })}
        </span>
    )
}
