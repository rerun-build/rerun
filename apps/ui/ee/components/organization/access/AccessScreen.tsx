'use client'

import { track } from '@rerun/analytics/client'
import type { AccessProfile, WorkspaceFeatures } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { assignAccessProfileAction, createAccessProfileAction, deleteAccessProfileAction, listAccessProfilesAction, updateAccessProfileAction } from '@/ee/actions/organization-access.actions'
import type { ConsoleAccess } from '@/ee/services/organization-access-profiles.service'
import { useErrorText } from '@/hooks/useErrorText'

import { useConsole, useWriteBlock } from '../ConsoleProvider'
import { useConsoleChange } from '../useConsoleChange'
import { useConsoleData } from '../useConsoleData'
import { AccessView } from './AccessView'
import type { NewProfile } from './profiles'

const KIND = { kind: 'access' } as const
const START_EVENT = { useOnly: 'use_only', standard: 'standard', full: 'full' } as const

export function AccessScreen({ initial }: { initial: ConsoleAccess }) {
    const t = useTranslations('organization.access.done')
    const errorText = useErrorText()
    const { workspaces, brand } = useConsole()
    const block = useWriteBlock()
    const { data, expect, reload } = useConsoleData<ConsoleAccess>(initial, listAccessProfilesAction)
    const { submit, change } = useConsoleChange(reload)

    const create = async ({ name, features, from }: NewProfile) => {
        const result = await submit(() => createAccessProfileAction({ name, settings: { features } }))
        if (result.ok) {
            if (from === 'copy') track('client_profile_duplicated', KIND)
            else track('client_profile_created', { ...KIND, from: START_EVENT[from] })
            toast.success(t('created', { name }))
        } else if (from === 'copy') toast.error(errorText(result))
        return result
    }

    const save = async (profile: AccessProfile, features: WorkspaceFeatures) => {
        const result = await submit(() => updateAccessProfileAction(profile.id, { settings: { features } }))
        if (!result.ok) return result
        track('client_profile_saved', KIND)
        toast.success(t('saved', { name: profile.name, count: profile.workspaceIds.length }))
        return result
    }

    const rename = async (profile: AccessProfile, name: string) => {
        if (name === profile.name) return { ok: true as const }
        const result = await submit(() => updateAccessProfileAction(profile.id, { name }))
        if (result.ok) track('client_profile_renamed', KIND)
        return result
    }

    const assign = async (profile: AccessProfile, workspaceIds: number[]) => {
        const result = await submit(() => assignAccessProfileAction(profile.id, workspaceIds))
        if (!result.ok) return result
        track('client_profile_clients_changed', { ...KIND, clients: workspaceIds.length })
        toast.success(t('moved', { count: workspaceIds.length, name: profile.name }))
        return result
    }

    const makeDefault = async (profile: AccessProfile) => {
        const result = await change(() => updateAccessProfileAction(profile.id, { isDefault: true }))
        if (!result.ok) return
        track('client_profile_default_changed', KIND)
        toast.success(t('madeDefault', { name: profile.name }))
    }

    const remove = async (profile: AccessProfile) => {
        const undo = expect(current => ({ ...current, profiles: current.profiles.filter(other => other.id !== profile.id) }))
        const result = await change(() => deleteAccessProfileAction(profile.id), undo)
        if (!result.ok) return
        track('client_profile_deleted', KIND)
        toast.success(t('deleted', { name: profile.name }))
    }

    return (
        <AccessView
            access={data}
            clients={workspaces}
            color={brand.color}
            block={block}
            onCreate={create}
            onSave={save}
            onRename={rename}
            onAssign={assign}
            onMakeDefault={profile => void makeDefault(profile)}
            onDelete={profile => void remove(profile)}
        />
    )
}
