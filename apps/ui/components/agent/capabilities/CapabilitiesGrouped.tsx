'use client'

import { PanelList, PanelScroller, PanelSection } from '@/components/ui/panel-list'
import { useTranslations } from 'next-intl'

import { byTheme } from './capability-themes'
import { CapabilityRow } from './CapabilityRow'
import { PresetRow } from './PresetRow'
import type { CapabilitiesProps } from './types'

// The preset on one line, then every capability under its theme.
export function CapabilitiesGrouped({ capabilities, ...preset }: CapabilitiesProps) {
    const t = useTranslations('agent.agentPanelTools.themes')
    return (
        <PanelScroller className="flex flex-col gap-5">
            <PresetRow {...preset} />
            {byTheme(capabilities).map(theme => (
                <PanelSection key={theme.id} label={t(theme.id)}>
                    <PanelList>
                        {theme.capabilities.map(capability => (
                            <CapabilityRow key={capability.id} capability={capability} />
                        ))}
                    </PanelList>
                </PanelSection>
            ))}
        </PanelScroller>
    )
}
