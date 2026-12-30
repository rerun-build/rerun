import { HITL_CANCELLED, pendingHealthRequest, serializeHealthShared, type HealthKind } from '@rerun/contracts'
import * as WebBrowser from 'expo-web-browser'
import { useMemo, useRef, useState } from 'react'

import { HealthAskCard } from '@/components/health/HealthAskCard'
import { useHealthSharing } from '@/components/health/useHealthSharing'
import { useLegalUrl } from '@/data/useBrand'
import { healthReader } from '@/health/reader'

import type { HitlWidgetProps } from './registry'

// The coworker is answered once the first days are with it: it reads them right away. Only this
// coworker is added to the ones that already read them.
export function HealthWidget({ pending, agentId, coworkerName, onAnswer }: HitlWidgetProps) {
    const asked = useMemo(() => pendingHealthRequest(pending.input).kinds, [pending.input])
    const { shared, access, sharing, pick, share } = useHealthSharing(asked)
    const privacyUrl = useLegalUrl('privacy')
    const [sent, setSent] = useState<readonly HealthKind[] | null>(null)
    const answered = useRef(false)

    const answer = (text: string) => {
        if (answered.current) return
        answered.current = true
        onAnswer(text)
    }

    const onShare = async () => {
        if (!healthReader) return
        const readable = await share(sharing.kinds, { ...access, agentIds: [...new Set([...access.agentIds, agentId])] })
        if (!readable?.length) return
        setSent(readable)
        answer(serializeHealthShared({ source: healthReader.source, kinds: readable }))
    }

    // What is shared already stays shared: only a new kind is added here.
    const onKind = (kind: HealthKind, on: boolean) => {
        if (on || !shared?.kinds.includes(kind)) pick(kind, on)
    }

    return (
        <HealthAskCard
            coworkerName={coworkerName}
            sharing={sent ? { ...sharing, phase: 'on', kinds: sent } : sharing}
            onKind={onKind}
            onShare={() => void onShare()}
            onOpenHealthConnect={() => (sharing.phase === 'missing' ? healthReader?.openStore() : healthReader?.openSettings())}
            onLater={() => answer(HITL_CANCELLED.health)}
            onPrivacy={privacyUrl ? () => void WebBrowser.openBrowserAsync(privacyUrl) : null}
        />
    )
}
