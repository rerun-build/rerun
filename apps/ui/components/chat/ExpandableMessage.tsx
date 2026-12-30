'use client'

import { AgentWorkspaceMessage } from '@/components/chat/AgentWorkspaceMessage'
import type { ComposerMention } from '@/lib/chat/composer-links'
import { ExpandableBlock } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

const COLLAPSED_HEIGHT = 384

type ExpandableMessageProps = {
    agentId?: string
    mentions?: ComposerMention[]
    children: string
}

/** A user message taller than the cap, which opens flush rather than flashing a fade it does not need. */
export function ExpandableMessage({ agentId, mentions, children }: ExpandableMessageProps) {
    const t = useTranslations('chat.message')
    return (
        <ExpandableBlock
            maxHeight={COLLAPSED_HEIGHT}
            badge={{ tone: 'white', className: '[--badge-fg:var(--bubble-ink)]! [--badge-soft:color-mix(in_srgb,var(--bubble-ink)_12%,transparent)]!' }}
            labels={{ more: t('showMore'), less: t('showLess') }}
        >
            <AgentWorkspaceMessage agentId={agentId} composerTokens mentions={mentions}>
                {children}
            </AgentWorkspaceMessage>
        </ExpandableBlock>
    )
}
