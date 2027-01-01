'use client'

import { track } from '@rerun/analytics/client'
import { useTranslations } from 'next-intl'

import { saveWorkspaceProAppsAction } from '@/ee/actions/organization.actions'
import type { ProAppSlots } from '@/ee/services/organization-pro-apps.service'
import { useActionRead } from '@/hooks/useActionRead'
import { randomUuid } from '@/lib/random-uuid'
import { readFromHub } from '@/lib/reads/read-from-hub'

import { useWriteGuard } from '../frame/WriteGuard'
import { WorkspaceProApps } from '../ProApps'
import { useTrialEndConfirm } from '../useTrialEndConfirm'
import { PendingSection } from './PendingSection'

// The accounts it gives the client are billed to the organization: owners only, like its models.
export function ClientProApps({ workspaceId, unavailable }: { workspaceId: number; unavailable?: string }) {
    const t = useTranslations('organization.proApps')
    const held = useWriteGuard('owner')
    const { confirmTrialEnd, dialog } = useTrialEndConfirm()
    const read = useActionRead(String(workspaceId), () => readFromHub('clientProApps', workspaceId))
    if (!read.data) return <PendingSection title={t('title')} rows={2} read={read} />

    const save = async (slots: ProAppSlots) => {
        const requestId = randomUuid()
        const result = await confirmTrialEnd(endTrial => saveWorkspaceProAppsAction(workspaceId, slots, requestId, endTrial))
        if (result.ok) {
            read.update(() => result.proApps)
            track('client_settings_changed', { setting: 'pro_apps', custom: true })
        }
        return result
    }
    return (
        <>
            {dialog}
            <WorkspaceProApps apps={read.data.apps} manual={read.data.manual} held={held} unavailable={unavailable} onSave={save} />
        </>
    )
}
