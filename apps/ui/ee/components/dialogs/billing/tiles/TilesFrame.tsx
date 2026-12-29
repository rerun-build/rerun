'use client'

import type { ComponentType, ReactNode } from 'react'

import { useSettingsSubPage, type SettingsSubPage } from '@/components/settings/settings-sub-page'
import { PanelSteps } from '@/components/ui/panel-steps'
import { cn } from '@/lib/utils'

export type TilesHeader = { icon: ComponentType<{ className?: string }> | ReactNode; title: string; description: string; backLabel?: string; trail?: SettingsSubPage['trail'] }

// Billing is a page of Settings: its home and the pages it opens slide in under the
// dialog's one header, which this reports to. The home only sharpens the description; any page past it
// names itself, and goes back unless it ends a flow. `scrollKey` is a step inside a page, which also
// starts at the top. `fill` takes the height of the page, for a form whose bar floats at its bottom.
export function TilesFrame({ header, stepKey, depth, scrollKey, fill = false, children }: { header: TilesHeader & { key: string; onBack?: () => void }; stepKey: string; depth: number; scrollKey?: string; fill?: boolean; children: ReactNode }) {
    const key = scrollKey ? `${header.key}:${scrollKey}` : header.key
    useSettingsSubPage(depth === 0 ? { key, description: header.description } : { key, icon: header.icon, title: header.title, description: header.description, onBack: header.onBack, trail: header.trail })

    return (
        <div className={cn('@container flex flex-col p-4', fill ? 'flex-1' : 'min-h-full')}>
            <PanelSteps stepKey={stepKey} depth={depth}>
                {children}
            </PanelSteps>
        </div>
    )
}
