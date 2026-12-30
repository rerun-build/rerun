'use client'

import { COWORKER_CONFIG_ACCESS, FEATURES_HIDDEN_WITH_COWORKER_CONFIG, WORKSPACE_ACCESS_PRESETS, WORKSPACE_FEATURE_GROUPS, type CoworkerConfigAccess, type WorkspaceAccessPreset, type WorkspaceFeature, type WorkspaceFeatures } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { PanelList } from '@/components/ui/panel-list'
import { PanelRow, PanelToggle } from '@/components/ui/panel-row'
import { Segmented } from '@/components/ui/segmented'
import { Skeleton, SkeletonPanelRows } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'

import { Section } from './parts'

const PRESETS = Object.keys(WORKSPACE_ACCESS_PRESETS) as WorkspaceAccessPreset[]
const LOCKED_BY_CONFIG = new Set<WorkspaceFeature>(FEATURES_HIDDEN_WITH_COWORKER_CONFIG)

// A shortcut leaves the Chief of Staff and the credits as they are: each is a choice of its own, not a level of access.
const withPreset = (preset: WorkspaceAccessPreset, { chiefOfStaff, credits }: WorkspaceFeatures): WorkspaceFeatures => ({ ...WORKSPACE_ACCESS_PRESETS[preset], chiefOfStaff, credits })

function presetOf(features: WorkspaceFeatures): WorkspaceAccessPreset | null {
    return PRESETS.find(preset => JSON.stringify(withPreset(preset, features)) === JSON.stringify(features)) ?? null
}

type AccessEditorProps = {
    value: WorkspaceFeatures
    onChange: (value: WorkspaceFeatures) => void
    // Why nothing can be changed, when nothing can.
    disabledReason?: string
}

// What the client of a workspace may do, feature by feature. The three shortcuts only fill the switches.
export function AccessEditor({ value, onChange, disabledReason }: AccessEditorProps) {
    const t = useTranslations('organization.access')
    const disabled = !!disabledReason
    const hiddenConfig = value.coworkerConfig === 'hidden'

    const set = (feature: WorkspaceFeature, on: boolean) => onChange({ ...value, [feature]: on })
    const setConfig = (coworkerConfig: CoworkerConfigAccess) => onChange({ ...value, coworkerConfig, ...(coworkerConfig === 'hidden' ? Object.fromEntries(FEATURES_HIDDEN_WITH_COWORKER_CONFIG.map(feature => [feature, false])) : {}) })

    return (
        <div className="space-y-8">
            <TooltipDisabledReason reason={disabledReason} className="flex w-full">
                <Segmented
                    label={t('presets.label')}
                    className="w-full max-w-md"
                    options={PRESETS.map(preset => ({ value: preset, label: t(`presets.${preset}`) }))}
                    value={presetOf(value)}
                    onChange={preset => !disabled && onChange(withPreset(preset, value))}
                />
            </TooltipDisabledReason>
            <Section title={t('coworkerConfig.title')}>
                <PanelRow
                    title={t('coworkerConfig.label')}
                    description={t('coworkerConfig.description')}
                    actions={
                        <TooltipDisabledReason reason={disabledReason}>
                            <Segmented variant="compact" label={t('coworkerConfig.label')} options={COWORKER_CONFIG_ACCESS.map(access => ({ value: access, label: t(`coworkerConfig.${access}`) }))} value={value.coworkerConfig} onChange={access => !disabled && setConfig(access)} />
                        </TooltipDisabledReason>
                    }
                />
            </Section>
            {(Object.keys(WORKSPACE_FEATURE_GROUPS) as (keyof typeof WORKSPACE_FEATURE_GROUPS)[]).map(group => (
                <Section key={group} title={t(`groups.${group}`)}>
                    <PanelList>
                        {WORKSPACE_FEATURE_GROUPS[group].map(feature => {
                            const locked = hiddenConfig && LOCKED_BY_CONFIG.has(feature)
                            const reason = disabledReason ?? (locked ? t('lockedByConfig') : undefined)
                            return <PanelToggle key={feature} title={t(`features.${feature}.label`)} description={t(`features.${feature}.description`)} checked={value[feature] && !locked} disabledReason={reason} onCheckedChange={on => set(feature, on)} />
                        })}
                    </PanelList>
                </Section>
            ))}
        </div>
    )
}

export function AccessEditorSkeleton() {
    return (
        <div className="space-y-8">
            <Skeleton className="h-8 w-full max-w-md rounded-md" />
            {[1, 4, 4].map((rows, index) => (
                <div key={index} className="space-y-2.5">
                    <Skeleton className="h-4 w-32" />
                    <SkeletonPanelRows rows={rows} className="p-0" />
                </div>
            ))}
        </div>
    )
}
