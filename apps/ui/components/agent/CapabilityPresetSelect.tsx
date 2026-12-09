'use client'

import { useTranslations } from 'next-intl'

import { CAPABILITY_PRESETS, type CapabilityPreset } from '@/components/agent/capability-presets'
import { OptionWithDescription } from '@/components/dialogs/AccessLevelOption'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { Loader2Icon } from '@/lib/icons'

type CapabilityPresetSelectProps = {
    // `null`: the capabilities were set one by one.
    preset: CapabilityPreset | null
    pending: boolean
    disabledReason?: string
    // Why Read only is shown, not offered: the box drops `readOnly` until its next update, or the kind keeps every tool.
    readOnlyUnavailable?: string
    onChange: (preset: CapabilityPreset) => void
}

export function CapabilityPresetSelect({ preset, pending, disabledReason, readOnlyUnavailable, onChange }: CapabilityPresetSelectProps) {
    const t = useTranslations('agent.agentPanelTools.presets')
    const shown = preset ?? 'custom'
    return (
        <TooltipDisabledReason reason={disabledReason} className="shrink-0">
            <Select value={shown} onValueChange={value => onChange(value as CapabilityPreset)} disabled={!!disabledReason || pending}>
                <SelectTrigger size="sm" className="w-full" aria-label={t('label')}>
                    {pending && <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />}
                    <SelectValue>{t(`${shown}.label`)}</SelectValue>
                </SelectTrigger>
                <SelectContent position="popper" align="end" className="w-(--radix-select-trigger-width) min-w-72 max-w-[calc(100vw-2rem)]">
                    {CAPABILITY_PRESETS.map(value => {
                        const unavailable = value === 'readOnly' ? readOnlyUnavailable : undefined
                        return (
                            <SelectItem key={value} value={value} disabled={!!unavailable}>
                                <OptionWithDescription label={t(`${value}.label`)} description={unavailable ?? t(`${value}.description`)} />
                            </SelectItem>
                        )
                    })}
                    {preset === null && (
                        <SelectItem value="custom" disabled>
                            <OptionWithDescription label={t('custom.label')} description={t('custom.description')} />
                        </SelectItem>
                    )}
                </SelectContent>
            </Select>
        </TooltipDisabledReason>
    )
}
