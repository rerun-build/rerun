'use client'

import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { OPTION_LIST_CLASS, OptionWithDescription } from '@/components/dialogs/AccessLevelOption'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

import type { WriteGuard } from '../frame/WriteGuard'
import type { ClientProfile } from './profiles'

const CUSTOM = 'custom'

type ProfilePickerProps<Profile extends ClientProfile> = {
    section: string
    profiles: Profile[]
    // Undefined while the client has settings of its own.
    value: Profile | undefined
    held: WriteGuard
    onPick: (profile: Profile) => void
    // What edits the profile it is on, for every client on it.
    edit: ReactNode
}

// The profile this client gets a section from. Picking one puts a custom client back on it.
export function ProfilePicker<Profile extends ClientProfile>({ section, profiles, value, held, onPick, edit }: ProfilePickerProps<Profile>) {
    const t = useTranslations('organization.client.profile')
    const tProfiles = useTranslations('organization.models.profiles')
    const pick = (id: string) => {
        const profile = profiles.find(candidate => candidate.id === id)
        if (profile && profile.id !== value?.id) onPick(profile)
    }
    return (
        <span className="flex items-center gap-1">
            <Select value={value?.id ?? CUSTOM} onValueChange={held.allow(pick)}>
                <SelectTrigger size="sm" aria-label={t('pick', { section })} className="w-auto max-w-44">
                    <SelectValue>{value?.name ?? t('custom')}</SelectValue>
                </SelectTrigger>
                <SelectContent position="popper" align="end" className={OPTION_LIST_CLASS}>
                    {!value && (
                        <SelectItem value={CUSTOM}>
                            <OptionWithDescription label={t('custom')} description={t('customHint')} />
                        </SelectItem>
                    )}
                    {profiles.map(profile => (
                        <SelectItem key={profile.id} value={profile.id}>
                            <OptionWithDescription label={profile.isDefault ? t('default', { name: profile.name }) : profile.name} description={tProfiles('usedBy', { count: profile.workspaceIds.length })} />
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            {edit}
        </span>
    )
}
