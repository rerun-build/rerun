'use client'

import type { ComponentType, ReactNode } from 'react'

import { useSettingsSubPage, type SettingsSubPage } from '@/components/settings/settings-sub-page'
import { PanelSteps } from '@/components/ui/panel-steps'

export type TilesHeader = { icon: ComponentType<{ className?: string }> | ReactNode; title: string; description: string; backLabel?: string; trail?: SettingsSubPage['trail'] }

// Billing is a page of Settings: its home and the pages it opens slide in under the
// dialog's one header, which this reports to. The home only sharpens the description; any page past it
// names itself, and goes back unless it ends a flow. `scrollKey` is a step inside a page, which also
// starts at the top.
export function TilesFrame({ header, stepKey, depth, scrollKey, children }: { header: TilesHeader & { key: string; onBack?: () => void }; stepKey: string; depth: number; scrollKey?: string; children: ReactNode }) {
    const key = scrollKey ? `${header.key}:${scrollKey}` : header.key
    useSettingsSubPage(depth === 0 ? { key, description: header.description } : { key, icon: header.icon, title: header.title, description: header.description, onBack: header.onBack, trail: header.trail })

    return (
        <div className="@container flex min-h-full flex-col p-4">
            <PanelSteps stepKey={stepKey} depth={depth}>
                {children}
            </PanelSteps>
        </div>
    )
}
