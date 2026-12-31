'use client'

import { CapabilityPresetSelect } from '@/components/agent/CapabilityPresetSelect'
import { PanelRow } from '@/components/ui/panel-row'
import { SlidersHorizontalIcon } from '@/lib/icons'
import { useTranslations } from 'next-intl'

import type { CapabilitiesProps } from './types'

type PresetRowProps = Omit<CapabilitiesProps, 'capabilities'>

export function PresetRow({ preset, presetPending, disabledReason, readOnlyUnavailable, onPreset }: PresetRowProps) {
    const t = useTranslations('agent.agentPanelTools.presets')
    return (
        <PanelRow
            icon={SlidersHorizontalIcon}
            title={t('label')}
            description={t(`${preset ?? 'custom'}.description`)}
            actions={
                <span className="min-w-36">
                    <CapabilityPresetSelect preset={preset} pending={!!presetPending} disabledReason={disabledReason} readOnlyUnavailable={readOnlyUnavailable} onChange={onPreset} />
                </span>
            }
        />
    )
}
