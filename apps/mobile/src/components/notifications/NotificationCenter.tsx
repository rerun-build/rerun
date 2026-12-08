import { EMAIL_CATEGORIES, NOTIFICATION_SCOPES, coworkerRuleOf, hasOwnRule, type CoworkerRule, type NotificationPrefs, type NotificationPrefsPatch, type NotificationScope } from '@rerun/contracts'
import type { PermissionStatus } from 'expo-notifications'
import { Platform, Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Badge } from '@/components/ui/Badge'
import { Card, CheckRow, GROUPED_ROW_HEIGHT, ICON_ROW_INSET, Section, SectionTitle, Separator, SettingsRow, SwitchRow } from '@/components/ui/GroupedList'
import { Icon, type IconName } from '@/components/ui/Icon'
import { Skeleton } from '@/components/ui/Skeleton'
import { showActionSheet } from '@/components/ui/system-dialogs'
import { translatorFor } from '@/i18n/translator'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

export type CoworkerOption = { id: string; name: string }

export const SCOPE_SYMBOLS: Record<NotificationScope, IconName> = {
    everything: 'users',
    mine: 'user-check',
    needed: 'bell',
    nothing: 'bell-off',
}

export type SettingsTranslator = ReturnType<typeof translatorFor<'mobileSettings'>>

export function ruleValue(rule: CoworkerRule, t: SettingsTranslator = translatorFor('mobileSettings')): string {
    if (rule.mode !== 'default') return t(`notifications.modes.${rule.mode}.label`)
    return rule.follow ? t('notifications.perCoworker.followsTasks') : t('notifications.perCoworker.yourSetting')
}

type NotificationCenterProps = {
    prefs: NotificationPrefs | null
    failed: boolean
    coworkers: CoworkerOption[] | null
    push: PermissionStatus | null
    // Whether this phone rings for the open workspace, unknown until it has a push token.
    pushOn: boolean | null
    pushLoading: boolean
    pushFailed: boolean
    workspaceName: string
    onEnablePush: () => void
    onDisablePush: () => void
    onOpenSettings: () => void
    onPatch: (patch: NotificationPrefsPatch) => void
    onOpenCoworker: (coworker: CoworkerOption) => void
}

export function Footnote({ children }: { children: string }) {
    return (
        <AppText variant="footnote" tone="muted" style={{ paddingHorizontal: spacing.lg }}>
            {children}
        </AppText>
    )
}

function PushOff({ push, onEnablePush, onOpenSettings }: Pick<NotificationCenterProps, 'onEnablePush' | 'onOpenSettings'> & { push: PermissionStatus }) {
    const t = useTranslations('mobileSettings.notifications.push')
    return (
        <View style={{ gap: spacing.sm }}>
            <Card>
                <SettingsRow icon="bell-off" label={t('label')} value={t('off')} />
                <Separator inset={ICON_ROW_INSET} />
                {push === 'undetermined' ? <SettingsRow label={t('turnOn')} onPress={onEnablePush} /> : <SettingsRow label={t('openSettings', { platform: Platform.OS })} accessory="external" onPress={onOpenSettings} />}
            </Card>
            <Footnote>{t('footnote', { platform: Platform.OS })}</Footnote>
        </View>
    )
}

// Allowed on the phone, push is still turned on one workspace at a time (RER-840). When the hub did not
// answer, the switch still works: flipping it asks again.
function PushSwitch({ on, failed, workspaceName, onEnablePush, onDisablePush }: Pick<NotificationCenterProps, 'workspaceName' | 'onEnablePush' | 'onDisablePush'> & { on: boolean; failed: boolean }) {
    const t = useTranslations('mobileSettings.notifications')
    return (
        <View style={{ gap: spacing.sm }}>
            <Card>
                <SwitchRow testID="switch-push" label={t('push.label')} value={on} onValueChange={value => (value ? onEnablePush() : onDisablePush())} />
            </Card>
            <Footnote>{failed ? t('loadFailed') : t(on ? 'push.workspaceOn' : 'push.workspaceOff', { workspace: workspaceName, platform: Platform.OS })}</Footnote>
        </View>
    )
}

function PushSkeleton() {
    return (
        <View testID="push-skeleton" style={{ gap: spacing.sm }}>
            <Card>
                <View style={{ height: GROUPED_ROW_HEIGHT, justifyContent: 'center', paddingHorizontal: spacing.lg }}>
                    <Skeleton style={{ width: '45%', height: 14 }} />
                </View>
            </Card>
            <Skeleton style={{ width: '70%', height: 12, marginLeft: spacing.lg }} />
        </View>
    )
}

function PushBlock({ push, pushOn, pushLoading, pushFailed, workspaceName, onEnablePush, onDisablePush, onOpenSettings }: Pick<NotificationCenterProps, 'pushOn' | 'pushLoading' | 'pushFailed' | 'workspaceName' | 'onEnablePush' | 'onDisablePush' | 'onOpenSettings'> & { push: PermissionStatus }) {
    if (push !== 'granted') return <PushOff push={push} onEnablePush={onEnablePush} onOpenSettings={onOpenSettings} />
    if (pushLoading) return <PushSkeleton />
    if (pushFailed) return <PushSwitch on={false} failed workspaceName={workspaceName} onEnablePush={onEnablePush} onDisablePush={onDisablePush} />
    if (pushOn === null) return null
    return <PushSwitch on={pushOn} failed={false} workspaceName={workspaceName} onEnablePush={onEnablePush} onDisablePush={onDisablePush} />
}

// The rule is what the row is for: a long name gives way before it does.
function CoworkerRuleRow({ name, value, onPress }: { name: string; value: string; onPress: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileSettings.notifications.perCoworker')
    return (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={t('rowLabel', { name, value })} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: GROUPED_ROW_HEIGHT, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: pressed ? theme.muted : 'transparent' })}>
            <AppText variant="body" numberOfLines={1} style={{ flex: 1 }}>
                {name}
            </AppText>
            <AppText variant="body" tone="muted" numberOfLines={1}>
                {value}
            </AppText>
            <Icon name="chevron-right" size={13} color={theme.mutedForeground} />
        </Pressable>
    )
}

function CenterSkeleton() {
    return (
        <View style={{ gap: spacing.xl }}>
            {[4, 1, 2].map((rows, index) => (
                <View key={index} style={{ gap: spacing.sm }}>
                    <Skeleton style={{ width: 120, height: 12, marginLeft: spacing.lg }} />
                    <Card>
                        {Array.from({ length: rows }, (_, row) => (
                            <View key={row} style={{ height: 52, justifyContent: 'center', paddingHorizontal: spacing.lg }}>
                                <Skeleton style={{ width: '60%', height: 14 }} />
                            </View>
                        ))}
                    </Card>
                </View>
            ))}
        </View>
    )
}

// The web's notification settings: which runs are worth hearing about, the email, a rule for a
// coworker apart, and the account emails. Toast and sound live in the browser, so they stay there.
export function NotificationCenter({ prefs, failed, coworkers, push, pushOn, pushLoading, pushFailed, workspaceName, onEnablePush, onDisablePush, onOpenSettings, onPatch, onOpenCoworker }: NotificationCenterProps) {
    const t = useTranslations('mobileSettings.notifications')
    const tSettings = useTranslations('mobileSettings')
    // The push block already says the hub did not answer: the page does not say it a second time.
    const pushSaysFailed = push === 'granted' && !pushLoading && pushFailed
    const pushOff = push !== null && <PushBlock push={push} pushOn={pushOn} pushLoading={pushLoading} pushFailed={pushFailed} workspaceName={workspaceName} onEnablePush={onEnablePush} onDisablePush={onDisablePush} onOpenSettings={onOpenSettings} />

    if (!prefs) {
        return (
            <>
                {pushOff}
                {failed ? !pushSaysFailed && <Footnote>{t('loadFailed')}</Footnote> : <CenterSkeleton />}
            </>
        )
    }

    const silent = prefs.scope === 'nothing'
    const listed = (coworkers ?? []).filter(coworker => hasOwnRule(coworkerRuleOf(prefs, coworker.id)))
    const addable = (coworkers ?? []).filter(coworker => !listed.includes(coworker))

    const pickCoworker = () =>
        showActionSheet({ title: t('perCoworker.pickTitle'), options: [...addable.map(coworker => coworker.name), t('perCoworker.cancel')], cancelButtonIndex: addable.length }, index => {
            const coworker = addable[index]
            if (coworker) onPatch({ coworkers: { [coworker.id]: { ...coworkerRuleOf(prefs, coworker.id), mode: 'everything' } } })
        })

    return (
        <>
            {pushOff}

            <Section title={t('scopeTitle')}>
                {NOTIFICATION_SCOPES.map((scope, index) => (
                    <View key={scope}>
                        {index > 0 && <Separator inset={ICON_ROW_INSET} />}
                        <CheckRow testID={`scope-${scope}`} icon={SCOPE_SYMBOLS[scope]} label={t(`scopes.${scope}.label`)} detail={t(`scopes.${scope}.detail`)} badge={scope === 'mine' ? <Badge label={t('recommended')} tone="brand" size="xs" /> : undefined} checked={prefs.scope === scope} onPress={() => onPatch({ scope })} />
                    </View>
                ))}
            </Section>

            <View style={{ gap: spacing.sm }}>
                <Card>
                    <SwitchRow testID="switch-email" label={t('email.label')} value={prefs.email} disabled={silent} onValueChange={email => onPatch({ email })} />
                </Card>
                <Footnote>{t('email.footnote')}</Footnote>
            </View>

            <View style={{ gap: spacing.sm }}>
                <SectionTitle>{t('perCoworker.title')}</SectionTitle>
                <Card>
                    {listed.map(coworker => (
                        <View key={coworker.id}>
                            <CoworkerRuleRow name={coworker.name} value={ruleValue(coworkerRuleOf(prefs, coworker.id), tSettings)} onPress={() => onOpenCoworker(coworker)} />
                            <Separator />
                        </View>
                    ))}
                    <SettingsRow icon="plus" label={t('perCoworker.add')} loading={coworkers === null} disabled={coworkers !== null && addable.length === 0} onPress={coworkers === null ? undefined : pickCoworker} />
                </Card>
                <Footnote>{listed.length === 0 ? t('perCoworker.empty') : t('perCoworker.detail')}</Footnote>
            </View>

            <Section title={t('accountEmails.title')}>
                {EMAIL_CATEGORIES.map((category, index) => (
                    <View key={category}>
                        {index > 0 && <Separator />}
                        <SwitchRow label={t(`accountEmails.${category}`)} value={prefs.categories[category]} onValueChange={on => onPatch({ categories: { [category]: on } })} />
                    </View>
                ))}
            </Section>
        </>
    )
}
