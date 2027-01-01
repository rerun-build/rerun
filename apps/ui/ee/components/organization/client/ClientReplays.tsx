'use client'

import { useTranslations } from 'next-intl'

import { PanelList } from '@/components/ui/panel-list'
import { PanelToggle } from '@/components/ui/panel-row'
import { saveWorkspaceReplaysAction } from '@/ee/actions/organization-replays.actions'
import { useActionRead } from '@/hooks/useActionRead'
import { MonitorIcon } from '@/lib/icons'
import { readFromHub } from '@/lib/reads/read-from-hub'

import { useWriteGuard } from '../frame/WriteGuard'
import { Section } from '../parts'
import { PendingSection } from './PendingSection'
import { useSettingChange } from './useSettingChange'

// Whether the screen of its sessions is recorded. Its events and errors go out either way.
export function ClientReplays({ workspaceId }: { workspaceId: number }) {
    const t = useTranslations('organization.client.replays')
    const held = useWriteGuard()
    const read = useActionRead(String(workspaceId), () => readFromHub('clientReplays', workspaceId))
    const change = useSettingChange('replays', read)
    if (read.data === undefined) return <PendingSection title={t('title')} rows={1} read={read} />
    return (
        <Section title={t('title')}>
            <PanelList>
                <PanelToggle icon={MonitorIcon} title={t('label')} description={t(read.data ? 'on' : 'off')} checked={read.data} onCheckedChange={held.allow((on: boolean) => void change({ next: () => on, save: () => saveWorkspaceReplaysAction(workspaceId, on), custom: true }))} />
            </PanelList>
        </Section>
    )
}
