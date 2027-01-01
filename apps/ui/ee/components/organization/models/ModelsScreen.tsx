'use client'

import type { AiLevelInput, AiProfile, OpenRouterModel, OrganizationModelKey } from '@rerun/contracts'
import { track } from '@rerun/analytics/client'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { assignAiProfileAction, createAiProfileAction, createModelKeyAction, deleteAiProfileAction, deleteModelKeyAction, loadAiModelsAction, updateAiProfileAction, updateModelKeyAction } from '@/ee/actions/organization-ai-profiles.actions'
import { saveOrganizationModelsAction } from '@/ee/actions/organization.actions'
import type { AiModelsPage, CustomAiClient } from '@/ee/services/organization-ai-profiles.service'

import { OrganizationAiDataSection } from '../ConsoleAiData'
import { useConsole, useWriteBlock } from '../ConsoleProvider'
import { useBlockReason } from '../useBlockReason'
import { useConsoleChange } from '../useConsoleChange'
import { useConsoleData } from '../useConsoleData'
import { ModelsView } from './ModelsView'

const KIND = { kind: 'ai' } as const

export function ModelsScreen({ initial, openRouterModels }: { initial: AiModelsPage; openRouterModels: OpenRouterModel[] }) {
    const t = useTranslations('organization.models')
    const { workspaces } = useConsole()
    const block = useWriteBlock('owner')
    const blockReason = useBlockReason(block)
    const { data, expect, reload } = useConsoleData<AiModelsPage>(initial, loadAiModelsAction)
    const { submit, change } = useConsoleChange(reload)

    const saveProfile = async (profile: AiProfile | null, input: { name: string; levels: AiLevelInput[] }) => {
        const result = await submit(() => (profile ? updateAiProfileAction(profile.id, input) : createAiProfileAction(input)))
        if (!result.ok) return result
        if (profile) track('client_profile_saved', KIND)
        else track('white_label_model_preset_created', { from: 'models_page' })
        return result
    }

    const makeDefault = async (profile: AiProfile) => {
        const undo = expect(current => ({ ...current, profiles: current.profiles.map(item => ({ ...item, isDefault: item.id === profile.id })) }))
        const result = await change(() => updateAiProfileAction(profile.id, { isDefault: true }), undo)
        if (!result.ok) return
        track('client_profile_default_changed', KIND)
        toast.success(t('profiles.madeDefault', { name: profile.name }))
    }

    const deleteProfile = async (profile: AiProfile) => {
        const undo = expect(current => ({ ...current, profiles: current.profiles.filter(item => item.id !== profile.id) }))
        const result = await change(() => deleteAiProfileAction(profile.id), undo)
        if (!result.ok) return
        track('client_profile_deleted', KIND)
        toast.success(t('profiles.deleted', { name: profile.name }))
    }

    const deleteKey = async (key: OrganizationModelKey) => {
        const undo = expect(current => ({ ...current, keys: current.keys.filter(item => item.id !== key.id) }))
        const result = await change(() => deleteModelKeyAction(key.id), undo)
        if (result.ok) toast.success(t('keys.removed', { name: key.name }))
    }

    const follow = async (client: CustomAiClient, profile: AiProfile) => {
        const undo = expect(current => ({ ...current, customClients: current.customClients.filter(item => item.id !== client.id) }))
        const result = await change(() => assignAiProfileAction(profile.id, [client.id]), undo)
        if (!result.ok) return
        track('client_profile_clients_changed', { ...KIND, clients: 1 })
        toast.success(t('custom.moved', { client: client.name, profile: profile.name }))
    }

    return (
        <ModelsView
            page={data}
            openRouterModels={openRouterModels}
            clientIcons={new Map(workspaces.map(workspace => [workspace.id, workspace.iconUrl]))}
            block={block}
            onNewProfile={() => track('white_label_ai_profile_new_clicked', { surface: 'models_page' })}
            onSaveProfile={saveProfile}
            onMakeDefault={profile => void makeDefault(profile)}
            onDeleteProfile={profile => void deleteProfile(profile)}
            onDeleteBlocked={() => track('client_profile_delete_blocked', KIND)}
            onAddKey={input => submit(() => createModelKeyAction(input))}
            onChangeKey={(key, input) => submit(() => updateModelKeyAction(key.id, input))}
            onDeleteKey={key => void deleteKey(key)}
            onSaveCap={monthlyCapUsd => submit(() => saveOrganizationModelsAction({ monthlyCapUsd }))}
            onFollow={(client, profile) => void follow(client, profile)}
        >
            <OrganizationAiDataSection blockReason={blockReason} />
        </ModelsView>
    )
}
