'use client'

import type { TableCard as TableCardData } from '@rerun/contracts'
import { TableCard as TableCardBase } from '@rerun/ui/chat'
import { rawUrlResolver, type RawUrlFor } from '@/lib/files/raw-url'
import { useOpenTable } from '@/components/chat/TableLinks'
import { useTranslations } from 'next-intl'

type TableCardProps = {
    /** Absent on read-only transcripts rendered outside a Box: the button then explains itself. */
    agentId?: string
    card: TableCardData
    /** Overridden by the design lab, which has no board to navigate. */
    onOpen?: () => void
    /** Where an image cell holding a workspace path loads from, when it is not the agent's own box. */
    rawUrlFor?: RawUrlFor
}

export function TableCard({ agentId, card, onOpen, rawUrlFor }: TableCardProps) {
    // Outside the board (a read-only transcript) nothing opens a table: the button then explains itself.
    const t = useTranslations('chat.tableCard')
    const open = useOpenTable(agentId)
    const target = onOpen ?? (open ? () => open(card) : undefined)
    const fileUrl = rawUrlResolver(agentId, rawUrlFor) ?? undefined

    return <TableCardBase card={card} onOpen={target} openDisabledReason={t('openDisabledReason')} fileUrl={fileUrl} />
}
