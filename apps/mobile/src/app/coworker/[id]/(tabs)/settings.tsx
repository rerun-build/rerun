import type { AgentModels } from '@rerun/contracts'
import { router } from 'expo-router'
import { useTranslations } from 'use-intl'

import { CoworkerPage } from '@/components/coworker/CoworkerPage'
import { useProfileOfTab } from '@/components/coworker/profile/profile-context'
import { ruleValue } from '@/components/notifications/NotificationCenter'
import { Card, ICON_ROW_INSET, Separator, SettingsRow } from '@/components/ui/GroupedList'
import { ProviderLogo } from '@/components/ui/ProviderLogo'
import { useAgentModels } from '@/data/useAgentModels'
import { useNotificationPrefs } from '@/data/useNotificationPrefs'

type DetailsTranslator = ReturnType<typeof useTranslations<'mobileCoworker.details'>>

// Its backup models by name, in order, and whether they are its own or the workspace's it follows.
function backupsValue({ groups, backups }: AgentModels, t: DetailsTranslator): string | null {
    if (!backups) return null
    const names = backups.chain.map(step => {
        const group = groups.find(entry => entry.connectionId === step.connectionId)
        return group?.models.find(model => model.id === step.model)?.label ?? step.model
    })
    const chain = names.length > 0 ? names.join(' → ') : t('none')
    return backups.own ? chain : t('backupsWorkspace', { chain })
}

// The coworker's settings: its name, its look and its Box, the model it runs and its backups, what of
// it reaches you, and Delete. The Chief of Staff comes with the workspace: it has no look and stays.
export default function CoworkerSettingsTab() {
    const profile = useProfileOfTab()
    const agentId = profile.agentId
    const t = useTranslations('mobileCoworker.details')
    const tProfile = useTranslations('mobileCoworker.profile')
    const { models, shown: model } = useAgentModels(agentId)
    const rule = useNotificationPrefs().ruleOf(agentId)
    // Read only: the chain is set on the web or by the Chief of Staff. Hidden until read, and by a hub that does not say it.
    const backups = models ? backupsValue(models, t) : null
    const locked = profile.lock.locked
    return (
        <CoworkerPage title={tProfile('tabs.settings')} onBack={profile.back}>
            <Card>
                <SettingsRow icon="pencil" label={tProfile('name')} value={profile.name} accessory={locked ? undefined : 'chevron'} onPress={locked ? undefined : profile.rename} />
                {!profile.isForeman && (
                    <>
                        {!locked && (
                            <>
                                <Separator inset={ICON_ROW_INSET} />
                                <SettingsRow icon="paintbrush" label={tProfile('appearance')} accessory="chevron" onPress={profile.openLook} />
                            </>
                        )}
                        <Separator inset={ICON_ROW_INSET} />
                        <SettingsRow icon="layers" label={tProfile('box')} value={profile.boxName ?? undefined} loading={profile.view === null} />
                    </>
                )}
            </Card>
            <Card>
                <SettingsRow testID="row-model" icon="cpu" label={t('model')} value={model?.label} valueIcon={model ? <ProviderLogo provider={model.provider} size={15} /> : undefined} loading={model === null} accessory="chevron" onPress={() => router.push({ pathname: '/model', params: { agent: agentId } })} />
                {backups !== null && (
                    <>
                        <Separator inset={ICON_ROW_INSET} />
                        <SettingsRow testID="row-backups" icon="life-buoy" label={t('backups')} value={backups} />
                    </>
                )}
            </Card>
            <Card>
                <SettingsRow testID="row-notifications" icon="bell" label={t('notifications')} value={rule ? ruleValue(rule) : undefined} loading={!rule} accessory="chevron" onPress={() => router.push({ pathname: '/coworker/[id]/notifications', params: { id: agentId, name: profile.name } })} />
            </Card>
            {!profile.isForeman && !profile.deleteLock.locked && (
                <Card>
                    <SettingsRow icon="trash" label={t('delete')} tone="destructive" onPress={profile.remove} />
                </Card>
            )}
        </CoworkerPage>
    )
}
