'use client'

import { COWORKER_CONFIG_ACCESS, FEATURES_HIDDEN_WITH_COWORKER_CONFIG, WORKSPACE_ACCESS_PRESETS, WORKSPACE_FEATURE_GROUPS, type CoworkerConfigAccess, type WorkspaceAccessPreset, type WorkspaceFeature, type WorkspaceFeatures } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { Segmented } from '@/components/ui/segmented'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { TooltipDisabledReason } from '@/components/ui/tooltip'

import { Section } from './parts'

const PRESETS = Object.keys(WORKSPACE_ACCESS_PRESETS) as WorkspaceAccessPreset[]
const LOCKED_BY_CONFIG = new Set<WorkspaceFeature>(FEATURES_HIDDEN_WITH_COWORKER_CONFIG)

// A shortcut leaves the Chief of Staff as it is: giving one is a choice of its own, not a level of access.
const withPreset = (preset: WorkspaceAccessPreset, { chiefOfStaff }: WorkspaceFeatures): WorkspaceFeatures => ({ ...WORKSPACE_ACCESS_PRESETS[preset], chiefOfStaff })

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
                <Row label={t('coworkerConfig.label')} description={t('coworkerConfig.description')}>
                    <TooltipDisabledReason reason={disabledReason}>
                        <Segmented variant="compact" label={t('coworkerConfig.label')} options={COWORKER_CONFIG_ACCESS.map(access => ({ value: access, label: t(`coworkerConfig.${access}`) }))} value={value.coworkerConfig} onChange={access => !disabled && setConfig(access)} />
                    </TooltipDisabledReason>
                </Row>
            </Section>
            {(Object.keys(WORKSPACE_FEATURE_GROUPS) as (keyof typeof WORKSPACE_FEATURE_GROUPS)[]).map(group => (
                <Section key={group} title={t(`groups.${group}`)}>
                    {WORKSPACE_FEATURE_GROUPS[group].map(feature => {
                        const locked = hiddenConfig && LOCKED_BY_CONFIG.has(feature)
                        const reason = disabledReason ?? (locked ? t('lockedByConfig') : undefined)
                        return (
                            <Row key={feature} label={t(`features.${feature}.label`)} description={t(`features.${feature}.description`)}>
                                <TooltipDisabledReason reason={reason}>
                                    <Switch aria-label={t(`features.${feature}.label`)} checked={value[feature] && !locked} disabled={!!reason} onCheckedChange={on => set(feature, on)} />
                                </TooltipDisabledReason>
                            </Row>
                        )
                    })}
                </Section>
            ))}
        </div>
    )
}

function Row({ label, description, children }: { label: string; description: string; children: ReactNode }) {
    return (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-border py-3 last:border-b-0">
            <div className="min-w-0 flex-1 basis-48">
                <p className="text-sm font-medium">{label}</p>
                <p className="text-sm text-muted-foreground">{description}</p>
            </div>
            <div className="shrink-0">{children}</div>
        </div>
    )
}

export function AccessEditorSkeleton() {
    return (
        <div className="space-y-8">
            <Skeleton className="h-8 w-full max-w-md rounded-md" />
            {[1, 4, 4].map((rows, index) => (
                <div key={index} className="space-y-3">
                    <Skeleton className="h-4 w-32" />
                    {Array.from({ length: rows }, (_, row) => (
                        <div key={row} className="flex items-center justify-between gap-6 py-2">
                            <div className="space-y-1.5">
                                <Skeleton className="h-4 w-28" />
                                <Skeleton className="h-3.5 w-56 max-w-full" />
                            </div>
                            <Skeleton className="h-5 w-9 rounded-full" />
                        </div>
                    ))}
                </div>
            ))}
        </div>
    )
}
