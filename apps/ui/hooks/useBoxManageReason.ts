'use client'

import { FOREMAN_AGENT_ID, type PermissionKey } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import { useRefusalInSpace, useRefusalOnAgent } from '@/hooks/useBoxAccess'
import type { PermissionRefusal } from '@/lib/board/box-access'

// Why a control of a coworker is disabled for someone who only uses its Box. The Chief of Staff sits
// in no Box: what it keeps is a workspace admin's to change.
export function useBoxManageReason(agentId?: string): string {
    return useTranslations('errors')(agentId === FOREMAN_AGENT_ID ? 'adminOnly' : 'boxManagerOnlyChange')
}

// The sentence of a refusal, read without a session: a lab draws the cards that call it.
export function useRefusalText(refusal: PermissionRefusal, agentId?: string | null): string {
    const t = useTranslations('errors')
    if (refusal === 'feature') return t('featureUnavailable')
    if (refusal === 'role') return t('missingPermission')
    return t(agentId === FOREMAN_AGENT_ID ? 'adminOnly' : 'boxManagerOnlyChange')
}

// Why a gesture on a coworker is closed: the role lacks the permission, or its Box is only used.
export function useAgentPermissionReason(key: PermissionKey, agentId: string | null | undefined): string {
    return useRefusalText(useRefusalOnAgent(key, agentId), agentId)
}

// Why the model of a coworker is locked: its own sentence when the Box is only used, the role's when
// the role lacks coworkers.edit.
export function useModelPickReason(agentId: string): string {
    const refusal = useRefusalOnAgent('coworkers.edit', agentId)
    const refusalText = useRefusalText(refusal, agentId)
    const boxReason = useTranslations('agent.modelsShared')('boxManageReason')
    return refusal === 'role' || refusal === 'feature' ? refusalText : boxReason
}

export function useSpacePermissionReason(key: PermissionKey, spaceId: string | null | undefined): string {
    return useRefusalText(useRefusalInSpace(key, spaceId))
}
