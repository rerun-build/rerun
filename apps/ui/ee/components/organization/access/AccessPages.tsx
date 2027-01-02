'use client'

import { COWORKER_CONFIG_ACCESS, WORKSPACE_FEATURE_GROUPS, type AccessProfile, type WorkspaceFeatures } from '@rerun/contracts'
import { InfoHint, UnsavedChangesBar } from '@rerun/ui/forms'
import { PanelList, PanelRow, PanelSection, PanelToggle, Segmented } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import Link from 'next/link'

import { Button } from '@/components/ui/button'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import { BriefcaseIcon, ChevronRightIcon, PlusIcon, SlidersHorizontalIcon, UsersIcon } from '@/lib/icons'

import type { WriteGuard } from '../frame/WriteGuard'
import { ClientLogos } from '../page/ClientLogos'
import { ConsolePage } from '../page/ConsolePage'
import { CrewLooks, CrewTile } from './crew'
import { FEATURE_ICONS, isLocked, isOn, PRESET_SCALE, presetOf, withCoworkerConfig, withPreset } from './features'
import { ProfileMenu, type ProfileMenuActions } from './ProfileMenu'
import { DefaultBadge } from './ProfileList'
import { clientsOf, type AccessClient } from './profiles'
import type { Drafts } from './useDrafts'

const GROUPS = Object.keys(WORKSPACE_FEATURE_GROUPS) as (keyof typeof WORKSPACE_FEATURE_GROUPS)[]

export const accessProfilePath = (id: string) => `${CONSOLE_SECTIONS.access}/${id}`

export type AccessProposalProps = { profiles: AccessProfile[]; clients: AccessClient[]; drafts: Drafts; held: WriteGuard; actions: ProfileMenuActions; onNew: () => void }

// A profile is named « Default » until the agency renames it: the badge would say the same word twice.
const showsDefault = ({ isDefault, name }: AccessProfile) => isDefault && name !== 'Default'

function useLevelName() {
    const t = useTranslations('organization.access')
    return (features: WorkspaceFeatures) => {
        const preset = presetOf(features)
        return preset ? t(`presets.${preset}`) : t('mix.label')
    }
}

function SaveBar({ drafts }: { drafts: Drafts }) {
    return <UnsavedChangesBar dirty={drafts.dirty} saving={drafts.saving} error={drafts.error} onSave={() => void drafts.save()} onDiscard={drafts.discard} />
}

// The profiles in one list, each leading to its own page, as the roles do.
export function AccessListPage({ profiles, clients, drafts, held, onNew }: AccessProposalProps) {
    const t = useTranslations('organization.access')
    const levelName = useLevelName()
    return (
        <ConsolePage
            title={t('title')}
            lead="What each client can use in their workspace."
            aside={
                <Button onClick={held.guard(onNew)} className="max-sm:w-full">
                    <PlusIcon />
                    {t('newProfile')}
                </Button>
            }
        >
            <CrewLooks>
                <PanelList>
                    {profiles.map(profile => (
                        <PanelRow
                            key={profile.id}
                            link={<Link href={accessProfilePath(profile.id)} />}
                            leading={<CrewTile features={drafts.of(profile)} />}
                            title={
                                <span className="flex items-center gap-2">
                                    {profile.name}
                                    {showsDefault(profile) && <DefaultBadge />}
                                </span>
                            }
                            description={levelName(drafts.of(profile))}
                            actions={
                                <span className="flex items-center gap-3">
                                    <ClientLogos clients={clientsOf(profile, clients)} className="max-sm:hidden" />
                                    <span className="text-xs text-muted-foreground tabular-nums">{t('clientCount', { count: profile.workspaceIds.length })}</span>
                                    <ChevronRightIcon className="size-4 text-muted-foreground rtl:rotate-180" />
                                </span>
                            }
                        />
                    ))}
                </PanelList>
            </CrewLooks>
        </ConsolePage>
    )
}

// One profile on its page: who has it, how much it opens, then every part in one column.
export function AccessProfilePage({ profile, clients, drafts, held, actions }: AccessProposalProps & { profile: AccessProfile }) {
    const t = useTranslations('organization.access')
    const features = drafts.of(profile)
    const preset = presetOf(features)
    const change = held.allow((next: WorkspaceFeatures) => drafts.set(profile, next))
    const mine = clientsOf(profile, clients)
    return (
        <ConsolePage
            back={{ label: t('title'), href: CONSOLE_SECTIONS.access!, always: true }}
            title={profile.name}
            aside={<ProfileMenu profile={profile} held={held} {...actions} />}
            footer={<SaveBar drafts={drafts} />}
        >
            <div className="flex w-full flex-col gap-8">
                <PanelList>
                    <PanelRow
                        icon={UsersIcon}
                        title={t('clientCount', { count: mine.length })}
                        description={mine.map(client => client.name).join(', ')}
                        actions={
                            <Button variant="outline" size="sm" onClick={held.guard(() => actions.onClients(profile))}>
                                {t('chooseClients')}
                            </Button>
                        }
                    />
                    <PanelRow
                        icon={SlidersHorizontalIcon}
                        title="Access level"
                        description={preset ? t(`starts.${preset}`) : t('mix.label')}
                        actions={<Segmented variant="compact" label="Access level" options={PRESET_SCALE.map(value => ({ value, label: t(`presets.${value}`) }))} value={preset} onChange={next => change(withPreset(next, features))} />}
                    />
                    <PanelRow
                        icon={BriefcaseIcon}
                        title={
                            <span className="flex items-center gap-1">
                                {t('coworkerConfig.label')}
                                <InfoHint about={t('coworkerConfig.label')}>{t('coworkerConfig.info')}</InfoHint>
                            </span>
                        }
                        description={t('coworkerConfig.description')}
                        actions={<Segmented variant="compact" label={t('coworkerConfig.label')} options={COWORKER_CONFIG_ACCESS.map(value => ({ value, label: t(`coworkerConfig.${value}`) }))} value={features.coworkerConfig} onChange={next => change(withCoworkerConfig(features, next))} />}
                    />
                </PanelList>
                {GROUPS.map(group => (
                    <PanelSection key={group} label={t(`groups.${group}`)}>
                        <PanelList>
                            {WORKSPACE_FEATURE_GROUPS[group].map(feature => (
                                <PanelToggle
                                    key={feature}
                                    icon={FEATURE_ICONS[feature]}
                                    title={t(`features.${feature}.label`)}
                                    description={t(`features.${feature}.description`)}
                                    checked={isOn(features, feature)}
                                    disabledReason={isLocked(features, feature) ? t('lockedByConfig') : undefined}
                                    onCheckedChange={next => change({ ...features, [feature]: next })}
                                />
                            ))}
                        </PanelList>
                    </PanelSection>
                ))}
            </div>
        </ConsolePage>
    )
}
