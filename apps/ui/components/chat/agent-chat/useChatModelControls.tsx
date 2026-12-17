'use client'

import { RERUN_CONNECTION_ID } from '@rerun/contracts'
import { track } from '@rerun/analytics/client'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import type { ModelSelection } from '@/hooks/useAgentModel'
import { useCanPickAgentModel } from '@/hooks/useBoxAccess'
import { useModelPickReason } from '@/hooks/useBoxManageReason'
import { useWorkspaceConnections } from '@/hooks/useWorkspaceConnections'
import { toGroup } from '@/lib/engine/model-groups'
import type { SubscriptionProvider } from '@/lib/engine/subscription-providers'
import { useModelPickerStore } from '@/stores/model-picker.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'

type ChatModelControlsOptions = {
    // The model picker of this chat, among those of every chat on screen.
    pickerKey: string
    agentId: string
    sessionId: string | null
    selectModel: (selection: ModelSelection) => void
    // A way out taken: the notice of the failure it fixes goes.
    clearFailure: () => void
}

/**
 * The model a coworker's conversation runs on and every way out of a model that cannot run: the gate
 * that holds a send without a usable model, the picker, a provider to sign in to again or to add, and
 * the plan already plugged into the Box.
 */
export function useChatModelControls({ pickerKey, agentId, sessionId, selectModel, clearFailure }: ChatModelControlsOptions) {
    const t = useTranslations('chat.agentChat')
    // Whether the agent has a usable model (an active provider + a picked model). Reported
    // by the ModelSelector; gates sending so we never silently fall back to an unconfigured
    // default model. Starts true so we don't block before the selector has reported.
    const [modelReady, setModelReady] = useState(true)
    // Whether the Box holds a connection of its own, reported by the ModelSelector: the subscription
    // pitch is for the users who brought none. Starts true so it never flashes before that answer.
    const [hasOwnConnection, setHasOwnConnection] = useState(true)
    const [activeConnectionId, setActiveConnectionId] = useState<string | null>(null)
    const [refusedModel, setRefusedModel] = useState<string | null>(null)
    // Credentials belong to the workspace, so both the subscription strip and the error notices'
    // action cells leave the chat for the AI providers dialog.
    const openAiProviders = useWorkspaceSettingsStore(state => state.openAiProviders)
    // A plan that is out, or that does not include the model, is fixed by picking another model for
    // the coworker, which is the composer's picker rather than the credentials dialog. Someone who may
    // not change the coworker's model sees the way out greyed, with the reason.
    const canPickModel = useCanPickAgentModel(agentId)
    const features = useWorkspaceFeatures()
    const lockedReason = useModelPickReason(agentId)
    const switchDisabledReason = canPickModel ? undefined : lockedReason
    // Only a spent plan picks the stopped turn back up on the model chosen: the other errors may have
    // failed before the engine stored the message, and Retry is what sends it again.
    const requestModelPicker = useModelPickerStore(state => state.request)
    const resumeOnPickRef = useRef(false)
    const [resumePicks, setResumePicks] = useState(0)
    const openModelPicker = useCallback(
        (resumeOnPick: boolean) => {
            resumeOnPickRef.current = resumeOnPick
            requestModelPicker(pickerKey)
        },
        [requestModelPicker, pickerKey]
    )
    const switchModel = useCallback(() => openModelPicker(false), [openModelPicker])
    const switchModelAndContinue = useCallback(() => openModelPicker(true), [openModelPicker])
    const handlePicked = useCallback(() => {
        if (!resumeOnPickRef.current) return
        resumeOnPickRef.current = false
        setResumePicks(count => count + 1)
    }, [])
    useEffect(() => {
        resumeOnPickRef.current = false
    }, [sessionId])
    // The keyless Rerun connection has no sign-in of its own, so it keeps the plain list.
    const reconnectAiProvider = useWorkspaceSettingsStore(state => state.reconnectAiProvider)
    const reconnectProvider = useCallback(() => {
        if (activeConnectionId && activeConnectionId !== RERUN_CONNECTION_ID) reconnectAiProvider(activeConnectionId)
        else openAiProviders()
    }, [activeConnectionId, openAiProviders, reconnectAiProvider])
    // A discovery pitch, not a repair: it lands on the subscriptions rather than on the routing.
    const connectSubscription = useCallback(() => {
        track('connection_cta_clicked', { source: 'chat_composer' })
        openAiProviders('plans')
    }, [openAiProviders])
    const addAiProvider = useWorkspaceSettingsStore(state => state.addAiProvider)
    // A Claude or ChatGPT plan already plugged into the Box, the Box default first. A conversation
    // that ran into the Rerun credit while one is there was pinned to Rerun: the way out is to run it
    // on that plan, not to sign in to it again.
    const { connections, boxDefault, grokOffered, antigravityOffered, kimiOffered } = useWorkspaceConnections()
    const ownConnection = useMemo(() => {
        const own = connections.filter(connection => connection.connected && connection.id !== RERUN_CONNECTION_ID)
        return own.find(connection => connection.id === boxDefault?.connectionId) ?? own[0] ?? null
    }, [connections, boxDefault])
    const tConnections = useTranslations('connections')
    const runOnOwnConnection = useMemo(() => {
        if (!ownConnection) return undefined
        const onUse = () => {
            track('connection_cta_clicked', { source: 'budget_notice_use_connection' })
            // The Box default is resolved by the engine on every run, so following it beats freezing it.
            if (boxDefault?.connectionId === ownConnection.id) selectModel({})
            else selectModel({ connectionId: ownConnection.id, model: toGroup(ownConnection, tConnections).defaultModel })
            clearFailure()
        }
        return { label: ownConnection.name, provider: ownConnection.provider, onUse }
    }, [ownConnection, boxDefault, tConnections, selectModel, clearFailure])
    const connectProvider = useCallback(
        (provider: SubscriptionProvider) => {
            track('connection_cta_clicked', { source: `budget_notice_${provider}` })
            addAiProvider(provider)
        },
        [addAiProvider]
    )
    const [hintArmed, setHintArmed] = useState(false)
    // Only surface the hint while it's both armed (a blocked send) and still no model.
    const showModelHint = hintArmed && !modelReady
    // Shared by the composer and the install gate, which both refuse to run without a model.
    const modelHint = showModelHint ? <p className="text-xs text-destructive">{refusedModel ?? t('selectModel')}</p> : null
    // A model the plan refuses has served models next to it: the picker opens on them right away.
    const blockSend = useCallback(() => {
        setHintArmed(true)
        if (refusedModel && canPickModel) switchModel()
    }, [refusedModel, canPickModel, switchModel])

    // What the ModelSelector of the composer and of the install gate reports back.
    const selectorReports = { onPicked: handlePicked, onReadyChange: setModelReady, onOwnConnectionChange: setHasOwnConnection, onConnectionChange: setActiveConnectionId, onRefusedModelChange: setRefusedModel }

    return {
        features,
        modelReady,
        hasOwnConnection,
        grokOffered,
        antigravityOffered,
        kimiOffered,
        switchDisabledReason,
        switchModel,
        switchModelAndContinue,
        resumePicks,
        reconnectProvider,
        connectSubscription,
        runOnOwnConnection,
        connectProvider,
        modelHint,
        blockSend,
        selectorReports,
    }
}
