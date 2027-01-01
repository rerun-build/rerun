'use client'

import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { PlacesGauge } from '../page/PlacesGauge'

// The workspaces of the plan, beside what opens another.
export function Places({ taken, max, trial, children }: { taken: number; max: number; trial: boolean; children: ReactNode }) {
    const t = useTranslations('organization.workspaces')
    const label = t('used', { taken, max })
    return (
        <div className="flex w-full flex-wrap items-end gap-x-6 gap-y-4 sm:w-auto">
            {max > 0 && (
                <div className="flex basis-full flex-col gap-2 sm:w-52 sm:basis-auto">
                    <p className="text-sm text-muted-foreground tabular-nums">{label}</p>
                    <PlacesGauge taken={taken} max={max} trial={trial} label={label} />
                </div>
            )}
            {children}
        </div>
    )
}
