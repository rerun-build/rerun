'use client'

import { SLOT_APP_SLUGS, type SlotAppSlug } from '@rerun/contracts'
import { useEffect, useState } from 'react'

import { getAppsOverviewAction } from '@/app/api/_actions/apps.actions'
import { useEnabledPaidApps } from '@/components/layout/FeatureFlagsProvider'
import type { AddonQuantities } from '@/ee/lib/billing/plans'
import { APP_ADDON_KEYS, type AppsOverview } from '@/lib/apps/types'

export type AppSlotsState = { overview: AppsOverview | null; loaded: boolean }

export type AppSlots = Record<SlotAppSlug, number>

export function appSlotsOf(quantities: AddonQuantities): AppSlots {
    return Object.fromEntries(SLOT_APP_SLUGS.map(slug => [slug, quantities[APP_ADDON_KEYS[slug]]])) as AppSlots
}

export function withAppSlots(quantities: AddonQuantities, slots: AppSlots): AddonQuantities {
    return { ...quantities, ...Object.fromEntries(SLOT_APP_SLUGS.map(slug => [APP_ADDON_KEYS[slug], slots[slug]])) }
}

// The accounts behind each app's slots: a slot only goes back once nothing fills it.
export function useAppSlots(slugs: SlotAppSlug[], skip = false): Partial<Record<SlotAppSlug, AppSlotsState>> {
    const enabled = useEnabledPaidApps()
    const wanted = skip ? [] : slugs.filter(slug => enabled.includes(slug))
    const key = wanted.join(',')
    const [state, setState] = useState<Partial<Record<SlotAppSlug, AppSlotsState>>>({})
    useEffect(() => {
        if (!key) return
        let active = true
        for (const slug of key.split(',') as SlotAppSlug[]) {
            void getAppsOverviewAction(slug).then(result => {
                if (active) setState(current => ({ ...current, [slug]: { overview: result.ok ? result.value : null, loaded: true } }))
            })
        }
        return () => {
            active = false
        }
    }, [key])
    return state
}
