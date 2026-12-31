'use client'

import { updateAgentConfigAction } from '@/app/api/_actions/agent.actions'
import type { AgentCapabilities } from '@/app/api/_actions/capabilities.actions'
import type { CapabilityPresetPatch } from '@/components/agent/capability-presets'
import { isRefusal, useActionRead } from '@/hooks/useActionRead'
import { useErrorText } from '@/hooks/useErrorText'
import { readBootPartFor } from '@/lib/boot/read-boot-part'
import type { EngineAgentConfigPatch } from '@/lib/engine/types'
import type { SuccessResult } from '@/lib/i18n/action-error'
import { bestEffort } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

// How long a machine that restarts is asked again before the panel says it does not answer.
const PATIENCE_MS = 30_000
const ASK_AGAIN_MS = 2_000

type CapabilityPatch = Partial<CapabilityPresetPatch> & Pick<EngineAgentConfigPatch, 'approver'>

export type CapabilitiesState = {
    data: AgentCapabilities | undefined
    // Set once waiting any longer is pointless: a refusal, or a machine still silent after the patience.
    error: unknown
    retry: () => void
    pending: ReadonlySet<string>
    // Shows `patch` at once, writes it, and puts back what it replaced when the write fails.
    save: (key: string, patch: CapabilityPatch, write?: () => Promise<SuccessResult>) => Promise<void>
}

function patched(current: AgentCapabilities, { tools = {}, selfImprovement = {}, ...settings }: CapabilityPatch): AgentCapabilities {
    const enabledIn = (family: string) => (family === 'self' ? selfImprovement.enabled : tools[family])
    return {
        ...current,
        families: current.families.map(entry => ({ ...entry, enabled: enabledIn(entry.family) ?? entry.enabled })),
        config: { ...current.config, ...settings, selfImprovement: { ...current.config.selfImprovement, ...selfImprovement } },
    }
}

function pick(source: object, like: object): object {
    return Object.fromEntries(Object.entries(source).filter(([key]) => key in like))
}

// What `patch` is about to replace, and nothing else: a change saved meanwhile is left alone.
function replacedBy({ families, config }: AgentCapabilities, { tools = {}, selfImprovement = {}, ...settings }: CapabilityPatch): CapabilityPatch {
    const switches = Object.fromEntries(families.map(entry => [entry.family, !!entry.enabled]))
    return { ...pick(config, settings), tools: pick(switches, tools) as Record<string, boolean>, selfImprovement: pick(config.selfImprovement, selfImprovement) }
}

export function useCapabilities(agentId: string): CapabilitiesState {
    const t = useTranslations('agent.agentPanelTools')
    const errorText = useErrorText()
    const { data, error, retry, update } = useActionRead(agentId, () => readBootPartFor('agentCapabilities', agentId))
    const [pending, setPending] = useState<ReadonlySet<string>>(new Set())
    const [patient, setPatient] = useState(true)
    const asksAgain = !!error && patient && !isRefusal(error)

    useEffect(() => {
        const timer = setTimeout(() => setPatient(false), PATIENCE_MS)
        return () => clearTimeout(timer)
    }, [agentId])

    useEffect(() => {
        if (!asksAgain) return
        const timer = setTimeout(retry, ASK_AGAIN_MS)
        return () => clearTimeout(timer)
    }, [asksAgain, error, retry])

    // The tools a capability lists follow what was saved: its runs get what the panel shows.
    const refreshTools = async () => {
        const { families } = await readBootPartFor('agentCapabilities', agentId)
        const toolsOf = new Map(families.map(entry => [entry.family, entry.tools]))
        update(current => ({ ...current, families: current.families.map(entry => ({ ...entry, tools: toolsOf.get(entry.family) ?? entry.tools })) }))
    }

    const save = async (key: string, patch: CapabilityPatch, write: () => Promise<SuccessResult> = () => updateAgentConfigAction(agentId, patch)) => {
        if (!data) return
        const replaced = replacedBy(data, patch)
        update(current => patched(current, patch))
        setPending(keys => new Set(keys).add(key))
        const result = await write().catch((): SuccessResult => ({ success: false }))
        if (!result.success) {
            update(current => patched(current, replaced))
            toast.error(errorText(result, t('updateFailed')))
        } else if ('skillWriting' in patch || 'readOnly' in patch) bestEffort(refreshTools(), 'coworker capability tools')
        setPending(keys => new Set([...keys].filter(entry => entry !== key)))
    }

    return { data, error: asksAgain ? null : error, retry, pending, save }
}
