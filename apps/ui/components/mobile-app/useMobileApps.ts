'use client'

import { detectMobileOs, type MobileOs } from '@rerun/contracts'
import { useClientValue } from '@rerun/ui/primitives'
import { useMemo } from 'react'

import { useBrand } from '@/components/brand/BrandProvider'
import { mobileAppsOf, type MobileApps } from '@/lib/mobile-app'

export function useMobileApps(): MobileApps | null {
    const brand = useBrand()
    const origin = useClientValue<string | null>(() => window.location.origin, null)
    const os = useClientValue<MobileOs | null>(() => detectMobileOs(navigator.userAgent), null)
    return useMemo(() => mobileAppsOf(brand, origin, os), [brand, origin, os])
}
