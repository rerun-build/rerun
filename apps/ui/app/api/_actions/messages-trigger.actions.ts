'use server'

import { messagesTriggerSchema, type MessagesChats, type MessagesTrigger } from '@rerun/contracts'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { createMessagesTrigger, updateMessagesTrigger, type MessagesTriggerParams } from '@/app/api/_services/agent-triggers.service'
import { withAutomationRoute, type SmartRoutingAsk } from '@/app/api/_services/automation-route.service'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { linkedMacs, macMessagesChats } from '@/app/api/_services/mac-messages.service'
import { followCoworker, participantIdOf } from '@/app/api/_services/notification-audience.service'
import type { LinkedMacs } from '@/lib/computers/types'
import { refusal, refusalOf, type SuccessResult } from '@/lib/i18n/action-error'
import { requireFeatureContext } from '@/lib/workspace/features.server'

export async function listLinkedMacsAction(): Promise<LinkedMacs> {
    return linkedMacs(await requireWorkspaceContext())
}

export async function listMacChatsAction(computerId: string): Promise<MessagesChats> {
    return macMessagesChats(await requireWorkspaceContext(), computerId)
}

export async function createMessagesTriggerAction(agentId: string, input: { messages: MessagesTrigger; body: string }): Promise<SuccessResult> {
    try {
        const ctx = await requireFeatureContext('triggers')
        const messages = messagesTriggerSchema.safeParse(input.messages)
        if (!messages.success || !input.body.trim()) return { success: false, ...refusal('createTriggerFailed') }
        await createMessagesTrigger(agentId, { messages: messages.data, body: input.body })
        await followCoworker(participantIdOf(ctx), ctx.workspace.id, agentId)
        return { success: true }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'createTriggerFailed') }
    }
}

export async function updateMessagesTriggerAction(agentId: string, slug: string, input: MessagesTriggerParams & SmartRoutingAsk): Promise<SuccessResult> {
    try {
        await requireFeatureContext('triggers')
        const messages = messagesTriggerSchema.optional().safeParse(input.messages)
        if (!messages.success) return { success: false, ...refusal('updateTriggerFailed') }
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        await updateMessagesTrigger(agentId, slug, { ...(await withAutomationRoute(conn, engineAgentId, input)), messages: messages.data })
        return { success: true }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'updateTriggerFailed') }
    }
}
