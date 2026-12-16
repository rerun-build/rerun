'use client'

import { FOREMAN_AGENT_ID } from '@rerun/contracts'

import { SkillProposalBlock as SkillProposalBlockBase } from '@rerun/ui/chat'
import { useBoxManageReason } from '@/hooks/useBoxManageReason'
import { useCanDecideForCoworker } from '@/hooks/useCanDecideForCoworker'
import { useBoardStore } from '@/stores/board.store'
import type { EngineSkillProposal } from '@/lib/engine/types'

export type SkillProposalBlockProps = {
    agentId?: string
    proposal: EngineSkillProposal
    pending?: boolean
    pinned?: boolean
    onDecide?: (proposalId: string, decision: 'accept' | 'dismiss') => void
    // Where the applied skill is read, when it is not on a coworker's panel of the board.
    onOpenSkill?: (slug: string) => void
}

export function SkillProposalBlock({ agentId, proposal, pending, pinned, onDecide, onOpenSkill }: SkillProposalBlockProps) {
    const manageReason = useBoxManageReason(agentId)
    const openAgentSkill = useBoardStore(s => s.openAgentSkill)
    const canManage = useCanDecideForCoworker(agentId)
    const decidable = Boolean(onDecide)
    const appliedSlug = proposal.appliedSlug
    // The Chief of Staff is no coworker of the board: selecting it there opens a panel on nobody.
    const openSkill = onOpenSkill ?? (agentId && agentId !== FOREMAN_AGENT_ID ? (slug: string) => openAgentSkill(agentId, slug) : undefined)

    return (
        <SkillProposalBlockBase
            mode={proposal.mode}
            title={proposal.title}
            summary={proposal.summary}
            state={proposal.status}
            count={proposal.instructions.length}
            instructions={proposal.instructions}
            error={proposal.error}
            pending={pending}
            pinned={pinned}
            onAccept={decidable ? () => onDecide?.(proposal.id, 'accept') : undefined}
            onDismiss={decidable ? () => onDecide?.(proposal.id, 'dismiss') : undefined}
            decisionDisabledReason={canManage ? undefined : manageReason}
            onOpenSkill={appliedSlug && openSkill ? () => openSkill(appliedSlug) : undefined}
        />
    )
}
