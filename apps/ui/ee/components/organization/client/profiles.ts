import { formatList } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'

import { useConsole } from '../ConsoleProvider'

export type ClientProfile = { id: string; name: string; isDefault: boolean; workspaceIds: number[] }

const NAMED = 2

export const profileOf = <Profile extends ClientProfile>(profiles: Profile[], workspaceId: number): Profile | undefined => profiles.find(profile => profile.workspaceIds.includes(workspaceId))

// On that profile, or on none.
export const withClientOn = <Profile extends ClientProfile>(profiles: Profile[], profileId: string | null, workspaceId: number): Profile[] =>
    profiles.map(profile => {
        const others = profile.workspaceIds.filter(id => id !== workspaceId)
        return { ...profile, workspaceIds: profile.id === profileId ? [...others, workspaceId] : others }
    })

// Which profile a section comes from, and the other clients a change of it would reach.
export function useProfileLine(workspaceId: number) {
    const t = useTranslations('organization.client.profile')
    const locale = useLocale()
    const { workspaces } = useConsole()
    return ({ name: profile, workspaceIds }: ClientProfile) => {
        const others = workspaces.filter(({ id }) => id !== workspaceId && workspaceIds.includes(id)).map(({ name }) => name)
        if (others.length === 0) return t('only', { profile })
        if (others.length <= NAMED) return t('shared', { profile, clients: formatList(others, locale) })
        return t('sharedMore', { profile, clients: others.slice(0, NAMED).join(', '), count: others.length - NAMED })
    }
}
