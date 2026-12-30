'use client'

import { pendingHealthRequest, type HealthDataShared } from '@rerun/contracts'
import { BorderBeam } from '@rerun/ui'
import { GlassStatus } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useRef } from 'react'

import { Button } from '@/components/ui/button'
import { HITL_CANCELLED } from '@/lib/chat-hitl'
import { HeartPulseIcon } from '@/lib/icons'

type HealthRequestCardProps = { input: Record<string, unknown>; coworkerName?: string; onReply: (text: string) => void }

// The card of `request_health_data` seen from a computer: only the phone holds the data, so it is
// answered there, in the same conversation. Declining works from anywhere.
export function HealthRequestCard({ input, coworkerName, onReply }: HealthRequestCardProps) {
    const t = useTranslations('chat.health')
    const { reason } = pendingHealthRequest(input)
    // Answering twice starts two runs on the same conversation: the latch has to be a ref.
    const answered = useRef(false)
    const skip = () => {
        if (answered.current) return
        answered.current = true
        onReply(HITL_CANCELLED.health)
    }

    return (
        <div className="relative space-y-3 overflow-hidden rounded-lg border border-border bg-muted/30 px-4 pt-3 pb-4" data-hitl="health">
            <BorderBeam animated pattern="arcs" tone="brand" glow width={1} duration={7} />
            <div className="relative flex items-center gap-2.5 text-sm">
                <HeartPulseIcon className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">{coworkerName ? t('askedBy', { coworker: coworkerName }) : t('title')}</span>
            </div>
            {reason && <p className="relative text-sm text-foreground">{reason}</p>}
            <div className="relative flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">{t('onPhone')}</p>
                <Button size="sm" variant="ghost" className="ms-auto" onClick={skip}>
                    {t('notNow')}
                </Button>
            </div>
        </div>
    )
}

export function HealthSharedReceipt({ shared, coworkerName }: { shared: HealthDataShared; coworkerName?: string }) {
    const t = useTranslations('chat.health')
    return (
        <div className="ms-auto flex min-w-0 max-w-[85%] items-center gap-2 text-sm text-muted-foreground">
            <GlassStatus />
            <span className="min-w-0 truncate">{[t('shared', { coworker: coworkerName || 'none' }), ...shared.kinds.map(kind => t(`kinds.${kind}`))].join(' · ')}</span>
        </div>
    )
}
