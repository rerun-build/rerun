'use client'

import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import type { ComponentProps } from 'react'

import { ConversationErrorNotice } from '@/components/chat/ConversationErrorNotice'
import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { useCanPickAgentModel } from '@/hooks/useBoxAccess'
import { useModelPickReason } from '@/hooks/useBoxManageReason'
import { useModelPickerStore } from '@/stores/model-picker.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'

/** Why the Chief of Staff's last turn failed, with a coworker's ways out: its own model picker, and the AI providers to sign in again. */
export function ForemanErrorNotice({ provider, ...notice }: ComponentProps<typeof ConversationErrorNotice>) {
    const features = useWorkspaceFeatures()
    const canPickModel = useCanPickAgentModel(FOREMAN_AGENT_ID)
    const lockedReason = useModelPickReason(FOREMAN_AGENT_ID)
    const requestModelPicker = useModelPickerStore(state => state.request)
    const openAiProviders = useWorkspaceSettingsStore(state => state.openAiProviders)
    return (
        <ConversationErrorNotice
            {...notice}
            provider={{
                ...provider,
                onSwitchModel: features.modelPicker ? () => requestModelPicker(FOREMAN_AGENT_ID) : undefined,
                switchDisabledReason: canPickModel ? undefined : lockedReason,
                onReconnect: features.aiProviders ? () => openAiProviders() : undefined,
            }}
        />
    )
}
