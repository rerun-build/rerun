import { HEALTH_KINDS, type HealthAccess } from '@rerun/contracts'
import { router } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { useMemo } from 'react'

import { AccessList, applyAccessChange } from '@/components/connectors/AccessList'
import { useConnectors } from '@/components/connectors/useConnectors'
import { HealthSheet } from '@/components/health/HealthSheet'
import { useHealthSharing } from '@/components/health/useHealthSharing'
import { useLegalUrl } from '@/data/useBrand'
import { healthReader } from '@/health/reader'

// The phone's health data, from the Vault or from the privacy link of Health Connect's own screen.
export default function HealthSheetScreen() {
    const { vault } = useConnectors(null)
    const { offered, shared, access, sharing, pick, share, stop, changeAccess } = useHealthSharing()
    const privacyUrl = useLegalUrl('privacy')
    // The person's own data: every coworker they can reach is theirs to allow, whatever their role.
    const everyCoworker = useMemo(() => vault && { boxes: vault.boxes, isAdmin: true, coworkers: vault.coworkers.map(coworker => ({ ...coworker, canManage: true })) }, [vault])

    if (!offered || !healthReader) return null
    const { openSettings, openStore } = healthReader
    const { phase } = sharing

    const onKind = (kind: (typeof HEALTH_KINDS)[number], on: boolean) => {
        const next = pick(kind, on)
        if (!shared) return
        void (next.length > 0 ? share(next, access) : stop())
    }
    const onAccess = (next: { everyone: boolean; ids: string[] }) => void changeAccess({ everyone: next.everyone, agentIds: next.ids } satisfies HealthAccess)
    const shownAccess = { everyone: access.everyone, ids: access.agentIds }

    return (
        <HealthSheet
            sharing={shared ? { ...sharing, phase: 'on' } : sharing}
            onKind={onKind}
            onContinue={phase === 'missing' ? openStore : () => void share(sharing.kinds, access)}
            onOpenHealthConnect={openSettings}
            onStop={() => void stop()}
            onClose={() => router.back()}
            onPrivacy={privacyUrl ? () => void WebBrowser.openBrowserAsync(privacyUrl) : null}
            access={everyCoworker ? <AccessList vault={everyCoworker} access={shownAccess} onChange={change => onAccess(applyAccessChange(shownAccess, change))} /> : undefined}
        />
    )
}
