import { modelLabel, type AiLevel, type OpenRouterModel, type OrganizationModelKey } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useMemo } from 'react'

import { RERUN_UPSTREAM_MODELS } from '@/lib/engine/constants'

import { modelDisplayName, modelOfEntry } from '../model-catalog'

export const modelIdOf = (level: AiLevel): string => (level.model || level.tier ? modelOfEntry(level, RERUN_UPSTREAM_MODELS) : '')

export function useModelName(openRouterModels: readonly OpenRouterModel[]) {
    const names = useMemo(() => new Map(openRouterModels.map(model => [model.id, modelDisplayName(model)])), [openRouterModels])
    return (id: string) => {
        const label = names.get(id) ?? modelLabel(id)
        return label === id ? id.slice(id.indexOf('/') + 1) : label
    }
}

export function useSourceName(keys: readonly OrganizationModelKey[]) {
    const t = useTranslations('organization.models.source')
    return (keyId: string | null) => (keyId === null ? t('credits') : t('key', { name: keys.find(key => key.id === keyId)?.name ?? '' }))
}

export const payersOf = (levels: readonly AiLevel[]): (string | null)[] => [...new Set(levels.map(level => level.keyId))]
