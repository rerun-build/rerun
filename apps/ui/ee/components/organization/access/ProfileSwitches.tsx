'use client'

import { COWORKER_CONFIG_ACCESS, WORKSPACE_FEATURE_GROUPS, type WorkspaceFeatures } from '@rerun/contracts'
import { InfoHint } from '@rerun/ui/forms'
import { Badge, PanelList, PanelRow, PanelSection, PanelToggle, Segmented } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { TaskCard } from '../page/ConsolePage'
import { FEATURE_ICONS, isLocked, isOn, withCoworkerConfig } from './features'
import { PresetPicker } from './PresetPicker'

const COLUMNS: (keyof typeof WORKSPACE_FEATURE_GROUPS)[][] = [['workspace'], ['coworkers', 'sharing']]

type SwitchesProps = { value: WorkspaceFeatures; onChange: (value: WorkspaceFeatures) => void }

// What a profile opens, each switch saying what the client gets in the state it is in.
export function ProfileSwitches({ value, onChange }: SwitchesProps) {
    const t = useTranslations('organization.access')
    return (
        <div className="flex flex-col gap-6">
            <TaskCard title={t('start.title')} line={t('start.line')}>
                <PresetPicker value={value} onChange={onChange} />
                <CoworkerSetup value={value} onChange={onChange} />
            </TaskCard>
            <div className="@container">
                <div className="grid grid-cols-[minmax(0,1fr)] gap-8 @3xl:grid-cols-2">
                    {COLUMNS.map(groups => (
                        <div key={groups[0]} className="flex min-w-0 flex-col gap-8">
                            {groups.map(group => (
                                <PanelSection key={group} label={t(`groups.${group}`)}>
                                    <PanelList>
                                        {WORKSPACE_FEATURE_GROUPS[group].map(feature => {
                                            const on = isOn(value, feature)
                                            return (
                                                <PanelToggle
                                                    key={feature}
                                                    icon={FEATURE_ICONS[feature]}
                                                    title={t(`features.${feature}.label`)}
                                                    description={t(`effects.${feature}.${on ? 'on' : 'off'}`)}
                                                    trailing={
                                                        !on && (
                                                            <Badge size="sm" tone="neutral" glow={false} className="max-sm:hidden">
                                                                {t('offForThem')}
                                                            </Badge>
                                                        )
                                                    }
                                                    checked={on}
                                                    disabledReason={isLocked(value, feature) ? t('lockedByConfig') : undefined}
                                                    onCheckedChange={next => onChange({ ...value, [feature]: next })}
                                                />
                                            )
                                        })}
                                    </PanelList>
                                </PanelSection>
                            ))}
                        </div>
                    ))}
                </div>
            </div>
        </div>
    )
}

function CoworkerSetup({ value, onChange }: SwitchesProps) {
    const t = useTranslations('organization.access.coworkerConfig')
    return (
        <PanelList>
            <PanelRow
                title={
                    <span className="flex items-center gap-1">
                        {t('label')}
                        <InfoHint about={t('label')}>{t('info')}</InfoHint>
                    </span>
                }
                description={t('description')}
                actions={<Segmented variant="compact" label={t('label')} options={COWORKER_CONFIG_ACCESS.map(access => ({ value: access, label: t(access) }))} value={value.coworkerConfig} onChange={access => onChange(withCoworkerConfig(value, access))} />}
            />
        </PanelList>
    )
}
