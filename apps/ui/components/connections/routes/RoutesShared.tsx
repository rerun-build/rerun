'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { modelName } from '@/lib/engine/ai-sources'
import { ProviderIcon } from '@/lib/engine/provider-icons'
import type { BoxConnection, BoxDefault } from '@/lib/engine/types'
import { useTranslations } from 'next-intl'

// Where a conversation goes when no route fits, when Jev is unsure or does not answer: the default model.
export function DefaultRouteLabel({ current, connections }: { current: BoxDefault; connections: BoxConnection[] }) {
    const t = useTranslations('connections.panel.routes')
    const { name: brandName } = useBrand()
    const provider = connections.find(c => c.id === current.connectionId)?.provider ?? 'rerun'
    return (
        <span className="flex min-w-0 items-center gap-1.5">
            <ProviderIcon provider={provider} className="size-3.5 shrink-0" />
            <span className="truncate">{t('followsDefault', { model: modelName(current.connectionId, current.model, brandName, connections) })}</span>
        </span>
    )
}
