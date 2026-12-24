import type { InstalledServiceView, McpServerView, VaultAccount } from '@rerun/contracts'
import { Image } from 'expo-image'
import { Fragment } from 'react'
import { Alert, StyleSheet, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { OPEN_LOCK, type ManageLock } from '@/auth/access'
import { AppText } from '@/components/ui/AppText'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, GROUPED_ROW_HEIGHT, Section, Separator, SettingsRow } from '@/components/ui/GroupedList'
import { CircleTrigger, MenuItem, NativeMenu } from '@/components/ui/NativeMenu'
import { Skeleton } from '@/components/ui/Skeleton'
import { SwipeAction } from '@/components/ui/SwipeAction'
import { FromVault } from '@/components/vault/FromVault'
import type { VaultLending } from '@/data/useVaultAccounts'
import { hubAssetUrl } from '@/lib/hub-asset'
import { FADE_IN, FADE_OUT, layoutTransition } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'
import { webHost } from '@/config/environment'

import { CoworkerPage, LoadFailed } from './CoworkerPage'

const ICON_SIZE = 32
const ROW_INSET = spacing.lg + ICON_SIZE + spacing.md

// The web's ServiceList words.
const ATTENTION: Partial<Record<InstalledServiceView['status'], { label: 'needsSignIn' | 'needsSetup' | 'error'; tone: 'orange' | 'red' }>> = {
    needs_auth: { label: 'needsSignIn', tone: 'orange' },
    needs_config: { label: 'needsSetup', tone: 'orange' },
    error: { label: 'error', tone: 'red' },
}

function AppIcon({ app, size = ICON_SIZE }: { app: { name: string; icon: string | null }; size?: number }) {
    const theme = useTheme()
    const uri = hubAssetUrl(app.icon)
    return (
        <View style={{ width: size, height: size, borderRadius: size > ICON_SIZE ? radius.md : radius.sm, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: theme.muted, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border, alignItems: 'center', justifyContent: 'center' }}>
            {uri ? (
                <Image source={{ uri }} contentFit="contain" style={{ width: Math.round(size * 0.68), height: Math.round(size * 0.68) }} />
            ) : (
                <AppText variant="headline" tone="muted" maxFontSizeMultiplier={1}>
                    {app.name.charAt(0)}
                </AppText>
            )}
        </View>
    )
}

type AppRowProps = { app: InstalledServiceView; connecting: boolean; readOnly: boolean; onConnect: () => void; vault?: VaultLending; onLent: () => void; onRemove?: () => void }

function AppRow({ app, connecting, readOnly, onConnect, vault, onLent, onRemove }: AppRowProps) {
    const t = useTranslations('mobileCoworker.apps')
    const attention = ATTENTION[app.status]
    const fromVault = app.status === 'needs_auth' && vault !== undefined && vault.accountsFor(app.slug).length > 0
    return (
        <View style={{ gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: GROUPED_ROW_HEIGHT - 8 }}>
                <AppIcon app={app} />
                <View
                    accessible={Boolean(onRemove)}
                    accessibilityActions={onRemove ? [{ name: 'remove', label: t('remove') }] : undefined}
                    onAccessibilityAction={event => event.nativeEvent.actionName === 'remove' && onRemove?.()}
                    style={{ flex: 1, minWidth: 0, gap: 2, alignItems: 'flex-start' }}
                >
                    <AppText variant="body" medium numberOfLines={1}>
                        {app.name}
                    </AppText>
                    {attention ? (
                        <Badge label={t(`status.${attention.label}`)} tone={attention.tone} size="xs" />
                    ) : app.label ? (
                        <AppText variant="footnote" tone="muted" numberOfLines={1}>
                            {app.label}
                        </AppText>
                    ) : null}
                </View>
                {app.status === 'needs_auth' && <Button label={fromVault ? t('connectNew') : t('connect')} variant="outline" size="sm" loading={connecting} disabled={readOnly || vault?.lending != null} onPress={onConnect} />}
            </View>
            {fromVault && (
                <View style={{ paddingLeft: ICON_SIZE + spacing.md }}>
                    <FromVault slug={app.slug} vault={vault} disabled={connecting} onLent={onLent} />
                </View>
            )}
        </View>
    )
}

type ServerRowProps = { server: McpServerView; signingIn: boolean; readOnly: boolean; onSignIn: () => void; onRemove: () => void }

// A server the coworker registered itself, outside the catalog: signed in again or removed from here,
// its token going with it.
function ServerRow({ server, signingIn, readOnly, onSignIn, onRemove }: ServerRowProps) {
    const t = useTranslations('mobileCoworker.apps')
    const attention = server.status === 'needs_auth' || server.status === 'error' ? ATTENTION[server.status] : undefined
    const needsSignIn = server.status === 'needs_auth' && server.canSignIn
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: GROUPED_ROW_HEIGHT - 8, paddingLeft: spacing.lg, paddingRight: spacing.sm, paddingVertical: spacing.sm }}>
            <AppIcon app={{ name: server.displayName, icon: server.icon }} />
            <View style={{ flex: 1, minWidth: 0, gap: 2, alignItems: 'flex-start' }}>
                <AppText variant="body" medium numberOfLines={1}>
                    {server.displayName}
                </AppText>
                {attention ? (
                    <Badge label={t(`status.${attention.label}`)} tone={attention.tone} size="xs" />
                ) : (
                    <AppText variant="footnote" tone="muted" numberOfLines={1}>
                        {server.host ? t('server.at', { host: server.host }) : t('server.label')}
                    </AppText>
                )}
            </View>
            {needsSignIn && <Button label={t('connect')} variant="outline" size="sm" loading={signingIn} disabled={readOnly} onPress={onSignIn} />}
            {!readOnly && (
                <NativeMenu label={t('server.more', { name: server.displayName })} trigger={<CircleTrigger symbol="ellipsis" />}>
                    {server.canSignIn && server.status === 'connected' ?<MenuItem label={t('server.signInAgain')} icon="refresh-cw" disabled={signingIn} onPress={onSignIn} /> : null}
                    <MenuItem label={t('server.remove')} icon="trash" destructive disabled={signingIn} onPress={onRemove} />
                </NativeMenu>
            )}
        </View>
    )
}

// An account of the Vault the coworker has no app for yet: "Add" lends it in one tap, no sign-in.
function VaultRow({ account, vault, onLent }: { account: VaultAccount; vault: VaultLending; onLent: () => void }) {
    const t = useTranslations('mobileCoworker.apps')
    const name = account.name ?? account.label
    const add = async () => {
        if (await vault.lend(account)) onLent()
    }
    return (
        <View style={{ gap: spacing.xs, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: GROUPED_ROW_HEIGHT - 8 }}>
                <AppIcon app={{ name, icon: null }} />
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <AppText variant="body" medium numberOfLines={1}>
                        {name}
                    </AppText>
                    {account.name && account.label !== account.name ? (
                        <AppText variant="footnote" tone="muted" numberOfLines={1}>
                            {account.label}
                        </AppText>
                    ) : null}
                </View>
                <Button label={t('addFromVault')} symbol="plus" variant="secondary" size="sm" loading={vault.lending === account.id} disabled={vault.lending !== null && vault.lending !== account.id} onPress={() => void add()} />
            </View>
            {vault.errorFor(account.slug) ? (
                <AppText variant="footnote" tone="destructive" style={{ paddingLeft: ICON_SIZE + spacing.md }}>
                    {vault.errorFor(account.slug)}
                </AppText>
            ) : null}
        </View>
    )
}

// The Vault's accounts of apps the coworker has not got at all; one it has, waiting on a sign-in, offers
// its accounts on its own row.
function VaultSection({ apps, vault, onLent }: { apps: InstalledServiceView[]; vault: VaultLending; onLent: () => void }) {
    const t = useTranslations('mobileCoworker.apps')
    const lendable = vault.accounts.filter(account => !apps.some(app => app.slug === account.slug))
    if (!vault.canAttach || lendable.length === 0) return null
    return (
        <View style={{ marginTop: spacing.lg }}>
            <Section title={t('inYourVault')}>
                {lendable.map((account, index) => (
                    <Fragment key={account.id}>
                        {index > 0 && <Separator inset={ROW_INSET} />}
                        <VaultRow account={account} vault={vault} onLent={onLent} />
                    </Fragment>
                ))}
            </Section>
        </View>
    )
}

function AppsSkeleton() {
    return (
        <Card>
            {[0, 1, 2].map(index => (
                <Fragment key={index}>
                    {index > 0 && <Separator inset={ROW_INSET} />}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: GROUPED_ROW_HEIGHT + 8, paddingHorizontal: spacing.lg }}>
                        <Skeleton style={{ width: ICON_SIZE, height: ICON_SIZE }} />
                        <Skeleton style={{ width: [120, 90, 140][index], height: 14 }} />
                    </View>
                </Fragment>
            ))}
        </Card>
    )
}

type CoworkerAppsProps = {
    // Null while on its way.
    apps: InstalledServiceView[] | null
    // The MCP servers it registered itself; null while on their way.
    servers?: McpServerView[] | null
    signingInServer?: string | null
    onServerSignIn?: (server: McpServerView) => void
    onServerRemove?: (server: McpServerView) => void
    connectingKey: string | null
    onConnect: (app: InstalledServiceView) => void
    // The Vault's accounts an app waiting on a sign-in can be lent instead.
    vault?: VaultLending
    onLent?: () => void
    failed?: boolean
    // Whether the caller can change the coworker's apps, and why not when they cannot.
    lock?: ManageLock
    // Takes the app from the coworker, once the person confirmed.
    onRemove?: (app: InstalledServiceView) => void
    onAdd: () => void
    onBack: () => void
}

// A swipe or VoiceOver asks first: an account lent by the Vault goes back there, any other loses its sign-in.
function useConfirmRemove(onRemove: (app: InstalledServiceView) => void) {
    const t = useTranslations('mobileCoworker.apps')
    const tCommon = useTranslations('mobileCommon.actions')
    return (app: InstalledServiceView) =>
        Alert.alert(t('removeTitle', { name: app.label ? `${app.name} · ${app.label}` : app.name }), app.vault ? t('removeLent') : t('removeRevoked'), [
            { text: tCommon('cancel'), style: 'cancel' },
            { text: t('remove'), style: 'destructive', onPress: () => onRemove(app) },
        ])
}

// An app shared with every coworker of the Vault is changed there, never taken from one of them.
const removable = (app: InstalledServiceView) => !app.vault?.sharedWithAll

// What the coworker is connected to, and the way to the catalog to add one more.
export function CoworkerApps({ apps, servers = [], signingInServer = null, onServerSignIn = () => {}, onServerRemove = () => {}, connectingKey, onConnect, vault, onLent = () => {}, failed, lock = OPEN_LOCK, onRemove, onAdd, onBack }: CoworkerAppsProps) {
    const theme = useTheme()
    const t = useTranslations('mobileCoworker.apps')
    const confirmRemove = useConfirmRemove(onRemove ?? (() => {}))
    const tAccess = useTranslations('mobileCoworker.access')
    return (
        <CoworkerPage title={t('title')} onBack={onBack}>
            <Card>
                <SettingsRow icon="plus" label={t('add')} accessory="chevron" disabled={lock.locked} onPress={onAdd} />
            </Card>
            <View style={{ gap: spacing.sm }}>
                {!apps ? (
                    failed ? <LoadFailed /> : <AppsSkeleton />
                ) : apps.length === 0 && servers === null ? (
                    <AppsSkeleton />
                ) : apps.length === 0 && servers?.length === 0 ? (
                    <Card>
                        <View style={{ padding: spacing.lg }}>
                            <AppText variant="body" tone="muted">
                                {t('empty')}
                            </AppText>
                        </View>
                    </Card>
                ) : (
                    <Card>
                        {apps.map((app, index) => {
                            const key = app.key ?? app.slug
                            const remove = onRemove && !lock.locked && removable(app) ? () => confirmRemove(app) : undefined
                            const row = <AppRow app={app} connecting={connectingKey === key} readOnly={lock.locked} onConnect={() => onConnect(app)} vault={vault} onLent={onLent} onRemove={remove} />
                            return (
                                <Fragment key={key}>
                                    {index > 0 && <Separator inset={ROW_INSET} />}
                                    {remove ? (
                                        <SwipeAction label={t('remove')} icon="trash" color={theme.destructive} onAction={remove}>
                                            {/* Opaque: the action waits behind the row. */}
                                            <View style={{ backgroundColor: theme.card }}>{row}</View>
                                        </SwipeAction>
                                    ) : (
                                        row
                                    )}
                                </Fragment>
                            )
                        })}
                        {servers?.map((server, index) => (
                            <Animated.View key={`mcp:${server.name}`} entering={FADE_IN} exiting={FADE_OUT} layout={layoutTransition}>
                                {apps.length + index > 0 && <Separator inset={ROW_INSET} />}
                                <ServerRow server={server} signingIn={signingInServer === server.name} readOnly={lock.locked} onSignIn={() => onServerSignIn(server)} onRemove={() => onServerRemove(server)} />
                            </Animated.View>
                        ))}
                    </Card>
                )}
                {apps && vault && !lock.locked && <VaultSection apps={apps} vault={vault} onLent={onLent} />}
                {lock.reason ? (
                    <AppText variant="footnote" tone="muted" style={{ paddingHorizontal: spacing.lg }}>
                        {tAccess(lock.reason, { host: webHost })}
                    </AppText>
                ) : null}
            </View>
        </CoworkerPage>
    )
}
