'use client'

import { callNames } from '@rerun/contracts'
import { useMemo } from 'react'

import { useBrand } from '@/components/brand/BrandProvider'
import { useConnectorServices } from '@/hooks/useConnectorServices'

// The names a call with this coworker is likely to hear, for its transcription to spell them right.
export function useCallNames(agentId: string): string[] {
    const { name: brand } = useBrand()
    const apps = useConnectorServices(agentId).map
    return useMemo(() => callNames(brand, [...apps.values()].map(app => app.name)), [brand, apps])
}
