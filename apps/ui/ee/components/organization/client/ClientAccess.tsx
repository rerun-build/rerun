'use client'

import { COWORKER_CONFIG_ACCESS, WORKSPACE_FEATURE_GROUPS, type AccessProfile, type CoworkerConfigAccess, type WorkspaceFeature, type WorkspaceFeatures } from '@rerun/contracts'
import { InfoHint } from '@rerun/ui/forms'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { PanelRow } from '@/components/ui/panel-row'
import { Segmented } from '@/components/ui/segmented'
import { assignAccessProfileAction } from '@/ee/actions/organization-access.actions'
import { saveWorkspaceAccessAction } from '@/ee/actions/organization.actions'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import { useActionRead } from '@/hooks/useActionRead'
import { PencilIcon } from '@/lib/icons'
import { readFromHub } from '@/lib/reads/read-from-hub'
import { cn } from '@/lib/utils'

import { FEATURE_ICONS, isLocked, isOn, sameFeatures, withCoworkerConfig } from '../access/features'
import { useWriteGuard } from '../frame/WriteGuard'
import { Section } from '../parts'
import { PendingSection } from './PendingSection'
import { ProfilePicker } from './ProfilePicker'
import { profileOf, useProfileLine, withClientOn } from './profiles'
import { useSettingChange } from './useSettingChange'

const GROUPS = Object.keys(WORKSPACE_FEATURE_GROUPS) as (keyof typeof WORKSPACE_FEATURE_GROUPS)[]

const COLOR_FADE = 'transition-colors duration-(--motion-fast) ease-standard'

// What the people of this client find in their workspace. Changed here, it leaves its profile for settings of its own.
export function ClientAccess({ workspaceId }: { workspaceId: number }) {
    const t = useTranslations('organization.client')
    const tAccess = useTranslations('organization.access')
    const held = useWriteGuard()
    const profileLine = useProfileLine(workspaceId)
    const read = useActionRead(String(workspaceId), () => readFromHub('clientAccess', workspaceId))
    const change = useSettingChange('access', read)
    // The profile it left on this page: set back as it was, the client is on it again.
    const [left, setLeft] = useState<AccessProfile | null>(null)
    if (!read.data) return <PendingSection title={t('access.title')} rows={4} read={read} />

    const { profiles, own } = read.data
    const profile = own ? undefined : (profileOf(profiles, workspaceId) ?? profiles.find(({ isDefault }) => isDefault))
    const features = own ?? profile?.settings.features
    if (!features) return null

    const assign = (to: AccessProfile) => {
        setLeft(null)
        void change({ next: current => ({ profiles: withClientOn(current.profiles, to.id, workspaceId), own: null }), save: () => assignAccessProfileAction(to.id, [workspaceId]), custom: false })
    }
    const set = (next: WorkspaceFeatures) => {
        if (left && sameFeatures(next, left.settings.features)) return assign(left)
        if (profile) setLeft(profile)
        void change({ next: current => ({ profiles: withClientOn(current.profiles, null, workspaceId), own: next }), save: () => saveWorkspaceAccessAction(workspaceId, { features: next }), custom: true })
    }

    return (
        <Section
            title={t('access.title')}
            description={profile ? profileLine(profile) : t('profile.customLine')}
            actions={
                <ProfilePicker
                    section={t('access.title')}
                    profiles={profiles}
                    value={profile}
                    held={held}
                    onPick={assign}
                    edit={
                        profile && (
                            <Button asChild variant="ghost" size="icon-sm" className="text-muted-foreground">
                                <Link href={CONSOLE_SECTIONS.access!} aria-label={t('profile.edit', { name: profile.name })}>
                                    <PencilIcon />
                                </Link>
                            </Button>
                        )
                    }
                />
            }
        >
            <PanelRow
                title={tAccess('coworkerConfig.label')}
                description={tAccess('coworkerConfig.description')}
                actions={<Segmented variant="compact" label={tAccess('coworkerConfig.label')} options={COWORKER_CONFIG_ACCESS.map(access => ({ value: access, label: tAccess(`coworkerConfig.${access}`) }))} value={features.coworkerConfig} onChange={held.allow((access: CoworkerConfigAccess) => set(withCoworkerConfig(features, access)))} />}
            />
            <div className="@container rounded-xl bg-muted/50 p-2">
                <div className="grid gap-4 @2xl:grid-cols-3">
                    {GROUPS.map(group => (
                        <div key={group} role="group" aria-label={tAccess(`groups.${group}`)} className="flex min-w-0 flex-col gap-0.5">
                            <span className="px-2 pt-2 pb-1 text-xs text-muted-foreground">{tAccess(`groups.${group}`)}</span>
                            {WORKSPACE_FEATURE_GROUPS[group].map(feature => (
                                <FeatureBox key={feature} feature={feature} on={isOn(features, feature)} locked={isLocked(features, feature)} onChange={held.allow((on: boolean) => set({ ...features, [feature]: on }))} />
                            ))}
                        </div>
                    ))}
                </div>
            </div>
        </Section>
    )
}

function FeatureBox({ feature, on, locked, onChange }: { feature: WorkspaceFeature; on: boolean; locked: boolean; onChange: (on: boolean) => void }) {
    const t = useTranslations('organization.access')
    const Glyph = FEATURE_ICONS[feature]
    const id = `client-access-${feature}`
    const label = t(`features.${feature}.label`)
    return (
        <div className={cn('flex min-w-0 items-center rounded-lg pe-1 hover:bg-background/70', COLOR_FADE)}>
            <label htmlFor={id} className={cn('flex min-w-0 flex-1 items-center gap-2.5 py-1.5 ps-2 text-sm', locked ? 'cursor-not-allowed opacity-50' : 'cursor-pointer')}>
                <Checkbox id={id} size="sm" checked={on} disabled={locked} onCheckedChange={value => onChange(value === true)} />
                <Glyph className={cn('size-4 shrink-0', COLOR_FADE, !on && 'text-muted-foreground/60')} />
                <span className={cn('truncate', COLOR_FADE, !on && 'text-muted-foreground')}>{label}</span>
            </label>
            <InfoHint about={label}>
                {t(`features.${feature}.description`)}
                {locked && <span className="mt-1 block text-muted-foreground">{t('lockedByConfig')}</span>}
            </InfoHint>
        </div>
    )
}
