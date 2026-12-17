import type { AgentModels, AgentStatus, AgentView, CoworkerFiles, InstalledServiceView, RoutineView } from '@rerun/contracts'
import { Pressable, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import type { ManageLock } from '@/auth/access'
import { AgentBuddy } from '@/components/buddy/AgentBuddy'
import { ErrorCard, errorCardActions } from '@/components/chat/ErrorCard'
import { ForemanOrb } from '@/components/orb/ForemanOrb'
import { AppText } from '@/components/ui/AppText'
import { moodOf } from '@/components/ui/CoworkerAvatar'
import { usePaneInsets } from '@/components/layout/PaneSize'
import { GlassButton } from '@/components/ui/GlassButton'
import { Icon } from '@/components/ui/Icon'
import { Card, ICON_ROW_INSET, Separator, SettingsRow } from '@/components/ui/GroupedList'
import { CircleTrigger, MenuItem, NativeMenu } from '@/components/ui/NativeMenu'
import { ProviderLogo } from '@/components/ui/ProviderLogo'
import type { ShownModel } from '@/data/useAgentModels'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'
import { webHost } from '@/config/environment'

import { CoworkerEmailLine } from './CoworkerEmailLine'
import { ChatButton, RenamableName } from './CoworkerHero'

const BUDDY_SIZE = 96

// `email`: its own address, absent while on its way or when the install sends no mail.
export type CoworkerSummary = { id: string; kind?: 'coworker' | 'foreman'; name: string; status: AgentStatus; boxName: string | null; email?: string | null }

type CoworkerDetailsProps = {
    coworker: CoworkerSummary
    model: ShownModel
    // What the coworker runs on, so that Reconnect opens that connection; null while on its way.
    models: AgentModels | null
    // Why it is in error, null when it is not.
    lastError: AgentView['lastError']
    // Null while on their way.
    files: CoworkerFiles | null
    apps: InstalledServiceView[] | null
    routines: RoutineView[] | null
    // The caller's rule for this coworker in words, null while on its way.
    notifications: string | null
    // What could not be read (a switched-off coworker, a Box that did not answer): its row stays empty.
    unavailable?: Partial<Record<'files' | 'apps' | 'routines', boolean>>
    // Why the coworker's screen cannot be opened (switched off, no machine), or null when it can.
    computerUnavailable: string | null
    canDelete: boolean
    // Whether the caller can change the coworker, and why not when they cannot.
    lock: ManageLock
    // Deleting and adding an app ask permissions of their own.
    deleteLock: ManageLock
    appsLock: ManageLock
    onBack: () => void
    onChat: () => void
    onAddApp: () => void
    onOpenConversation: (conversationId: string) => void
    // Puts the coworker's error mark away; absent where it cannot be.
    onClearError?: () => void
    onModel: () => void
    onRename: () => void
    onLook: () => void
    onDelete: () => void
    onFiles: () => void
    onApps: () => void
    onRoutines: () => void
    onComputer: () => void
    onNotifications: () => void
}

export const needsAttention = (app: InstalledServiceView) => app.status !== 'active'

type DetailsTranslator = ReturnType<typeof useTranslations<'mobileCoworker.details'>>

function appsValue(apps: InstalledServiceView[], t: DetailsTranslator): string {
    const broken = apps.filter(needsAttention).length
    if (broken > 0) return t('appsToConnect', { count: broken })
    return apps.length > 0 ? t('appsConnected', { count: apps.length }) : t('none')
}

function filesValue({ files, truncated }: CoworkerFiles, t: DetailsTranslator): string {
    if (files.length === 0) return t('none')
    return truncated ? t('filesTruncated', { count: files.length }) : t('filesCount', { count: files.length })
}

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

function routinesValue(routines: RoutineView[], t: DetailsTranslator): string {
    if (routines.length === 0) return t('none')
    return t('routinesOn', { count: routines.filter(routine => routine.enabled).length })
}

// The coworker at a glance, from its conversation: the model it runs, what it made, what it is connected to, what runs on its own, its
// screen, and what of it reaches you. Anything deeper stays on the web, or is asked in the chat.
export function CoworkerDetails({ coworker, model, models, lastError, files, apps, routines, notifications, unavailable = {}, computerUnavailable, canDelete, lock, deleteLock, appsLock, onBack, onChat, onAddApp, onOpenConversation, onClearError, onModel, onRename, onLook, onDelete, onFiles, onApps, onRoutines, onComputer, onNotifications }: CoworkerDetailsProps) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const pane = usePaneInsets()
    const topBar = usePaneInsets({ clearWindowControls: true })
    const t = useTranslations('mobileCoworker.details')
    const tAccess = useTranslations('mobileCoworker.access')
    // Read only: the chain is set on the web or by the Chief of Staff. Hidden until read, and by a hub that does not say it.
    const backups = models ? backupsValue(models, t) : null
    return (
        <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={{ paddingTop: insets.top + spacing.xs, paddingBottom: insets.bottom + spacing.xl, paddingLeft: spacing.lg + pane.left, paddingRight: spacing.lg + pane.right, gap: spacing.xl }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginLeft: topBar.left - pane.left, marginRight: topBar.right - pane.right }}>
                <GlassButton symbol="chevron-left" label={t('back')} onPress={onBack} />
                {/* The Chief of Staff comes with the workspace: there is nothing to delete. */}
                {coworker.kind !== 'foreman' && (
                    <NativeMenu glass="circle" label={t('more')} trigger={<CircleTrigger symbol="ellipsis" />}>
                        <MenuItem label={t('delete')} icon="trash" destructive onPress={onDelete} disabled={!canDelete || deleteLock.locked} />
                    </NativeMenu>
                )}
            </View>

            <View style={{ alignItems: 'center', gap: spacing.sm }}>
                {coworker.kind === 'foreman' ? (
                    <ForemanOrb size={BUDDY_SIZE} state={coworker.status === 'working' ? 'thinking' : 'idle'} />
                ) : (
                    <Pressable testID="change-look" accessibilityRole="button" accessibilityLabel={t('appearance')} disabled={lock.locked} onPress={onLook} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
                        <AgentBuddy agentId={coworker.id} size={BUDDY_SIZE} mood={moodOf(coworker.status)} />
                        {!lock.locked && (
                            <View style={{ position: 'absolute', right: 2, bottom: 6, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border }}>
                                <Icon name="pencil" size={13} color={theme.foreground} />
                            </View>
                        )}
                    </Pressable>
                )}
                <View style={{ alignItems: 'center', gap: 2, alignSelf: 'stretch' }}>
                    <RenamableName name={coworker.name} canRename={!lock.locked} onRename={onRename} />
                    {coworker.email ? <CoworkerEmailLine address={coworker.email} /> : null}
                    {coworker.boxName ? (
                        <AppText variant="footnote" tone="muted" numberOfLines={1}>
                            {coworker.boxName}
                        </AppText>
                    ) : null}
                </View>
                <ChatButton name={coworker.name} onChat={onChat} />
                {lock.reason ? (
                    <AppText variant="footnote" tone="muted" style={{ textAlign: 'center' }}>
                        {tAccess(lock.reason, { host: webHost })}
                    </AppText>
                ) : null}
            </View>

            {lastError ? <ErrorCard message={lastError.message} retryLabel={t('openConversation')} onRetry={() => onOpenConversation(lastError.conversationId)} {...errorCardActions(coworker.id, models, 'profile')} onSwitchModel={onModel} onClear={onClearError} /> : null}

            <Card>
                <SettingsRow testID="row-model" icon="cpu" label={t('model')} value={model?.label} valueIcon={model ? <ProviderLogo provider={model.provider} size={15} /> : undefined} loading={model === null} accessory="chevron" onPress={onModel} />
                {backups !== null && (
                    <>
                        <Separator inset={ICON_ROW_INSET} />
                        <SettingsRow testID="row-backups" icon="life-buoy" label={t('backups')} value={backups} />
                    </>
                )}
            </Card>

            <Card>
                <SettingsRow icon="folder" label={t('files')} value={files ? filesValue(files, t) : undefined} loading={!files && !unavailable.files} accessory="chevron" onPress={onFiles} />
                <Separator inset={ICON_ROW_INSET} />
                <SettingsRow icon="layout-grid" label={t('apps')} value={apps ? appsValue(apps, t) : undefined} loading={!apps && !unavailable.apps} accessory="chevron" onPress={onApps} />
                <Separator inset={ICON_ROW_INSET} />
                <SettingsRow icon="plus" label={t('addApp')} disabled={appsLock.locked} onPress={onAddApp} />
                <Separator inset={ICON_ROW_INSET} />
                <SettingsRow icon="clock" label={t('routines')} value={routines ? routinesValue(routines, t) : undefined} loading={!routines && !unavailable.routines} accessory="chevron" onPress={onRoutines} />
                <Separator inset={ICON_ROW_INSET} />
                <SettingsRow icon="monitor" label={t('computer')} value={computerUnavailable ?? (coworker.status === 'working' ? t('working') : t('idle'))} accessory="chevron" disabled={!!computerUnavailable} onPress={onComputer} />
            </Card>

            <Card>
                <SettingsRow testID="row-notifications" icon="bell" label={t('notifications')} value={notifications ?? undefined} loading={notifications === null} accessory="chevron" onPress={onNotifications} />
            </Card>
        </ScrollView>
    )
}
