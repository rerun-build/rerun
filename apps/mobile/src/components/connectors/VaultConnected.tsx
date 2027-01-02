import type { WorkspaceVault, WorkspaceVaultEntry } from '@rerun/contracts'
import { Fragment } from 'react'
import { Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Card, Separator } from '@/components/ui/GroupedList'
import { Icon } from '@/components/ui/Icon'
import type { VaultHealth } from '@/components/health/useVaultHealth'
import { webHost } from '@/config/environment'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

import { ConnectorLogo } from './ConnectorLogo'
import { ConnectorRow, ROW_INSET } from './ConnectorRow'
import { SectionHeading } from './ConnectorsScreen'
import { EmptyConnected } from './EmptyConnected'
import type { Connector } from './connectors-model'

// Who holds an entry, in words: every coworker, nobody, or their names.
function useUsedBy(vault: WorkspaceVault) {
    const t = useTranslations('mobileConnectors.connected')
    const names = new Map(vault.coworkers.map(coworker => [coworker.id, coworker.name]))
    return (entry: Pick<WorkspaceVaultEntry, 'sharedWithAll' | 'coworkerIds'>) => {
        if (entry.sharedWithAll) return t('everyone')
        const held = entry.coworkerIds.flatMap(id => names.get(id) ?? [])
        return held.length ? held.join(', ') : t('nobody')
    }
}

const asConnector = (entry: WorkspaceVaultEntry, catalog: Map<string, Connector>): Connector =>
    (entry.slug && catalog.get(entry.slug)) || { slug: entry.slug ?? entry.id, name: entry.name, category: 'other', summary: '', can: '', icon: entry.icon, featuredRank: null, requiresSecrets: false, authMethods: null, installStatus: null, usagePrice: null }

function RepairCard({ entry, connector, usedBy, onOpen, onReconnect }: { entry: WorkspaceVaultEntry; connector: Connector; usedBy: string; onOpen: () => void; onReconnect: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileConnectors.connected')
    return (
        <Card>
            <Pressable onPress={onOpen} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.md, backgroundColor: pressed ? theme.muted : 'transparent' })}>
                <ConnectorLogo app={connector} badge="failed" />
                <View style={{ flex: 1, minWidth: 0 }}>
                    <AppText numberOfLines={1} medium style={{ fontSize: 17, lineHeight: 22 }}>
                        {t('brokenTitle', { name: connector.name })}
                    </AppText>
                    <AppText variant="footnote" tone="muted" numberOfLines={2}>
                        {t('brokenBody', { account: entry.account ?? connector.name, coworkers: usedBy })}
                    </AppText>
                </View>
            </Pressable>
            {entry.signsIn && (
                <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.lg }}>
                    <ReconnectButton connector={connector} onPress={onReconnect} />
                </View>
            )}
        </Card>
    )
}

// "Reconnect" with the app's logo on it, the button an entry that lost its sign-in shows.
export function ReconnectButton({ connector, onPress, busy = false }: { connector: { name: string; icon: string | null }; onPress: () => void; busy?: boolean }) {
    const theme = useTheme()
    const t = useTranslations('mobileConnectors.connected')
    return (
        <Pressable onPress={onPress} disabled={busy} accessibilityRole="button" style={({ pressed }) => ({ height: 48, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, backgroundColor: theme.primary, opacity: pressed || busy ? 0.7 : 1 })}>
            <ConnectorLogo app={connector} size={24} />
            <AppText variant="headline" style={{ color: theme.primaryForeground }}>
                {t('reconnect', { name: connector.name })}
            </AppText>
        </Pressable>
    )
}

const otherKindOf = (entry: WorkspaceVaultEntry) => {
    if (entry.api) return 'api'
    if (entry.login) return 'login'
    return entry.kind === 'secret' ? 'secret' : 'server'
}

// A secret opens its entry, where its value is replaced; a server or an API is read here and changed on the web.
function OtherRow({ entry, usedBy, onOpen }: { entry: WorkspaceVaultEntry; usedBy: string; onOpen?: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileConnectors.connected')
    return (
        <Pressable
            onPress={onOpen}
            disabled={!onOpen}
            accessibilityRole={onOpen ? 'button' : undefined}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: pressed ? theme.muted : 'transparent' })}
        >
            <View style={{ width: 40, height: 40, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.muted }}>
                <Icon name={entry.api ? 'globe' : entry.kind === 'secret' ? 'key' : 'server'} size={19} color={theme.foreground} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
                <AppText numberOfLines={1} style={{ fontSize: 17, lineHeight: 22 }}>
                    {entry.name}
                </AppText>
                <AppText variant="footnote" tone="muted" numberOfLines={1}>
                    {`${t(otherKindOf(entry))} · ${usedBy}`}
                </AppText>
            </View>
            {onOpen && <Icon name="chevron-right" size={14} color={theme.mutedForeground} />}
        </Pressable>
    )
}

type VaultConnectedProps = {
    vault: WorkspaceVault
    catalog: Map<string, Connector>
    // The health data this phone shares: the person's own, never an entry of the Vault.
    health: VaultHealth | null
    onHealth: () => void
    reconnecting: string | null
    onEntry: (entry: WorkspaceVaultEntry) => void
    onReconnect: (entry: WorkspaceVaultEntry) => void
    onConnect: (entry: WorkspaceVaultEntry) => void
    onWeb: () => void
    onBrowse: () => void
}

// "Connected" from the menu: the whole Vault. What lost its sign-in first, then the apps (the ones
// waiting for their first sign-in say so), then the servers and keys, added on the web: a key opens its entry.
export function VaultConnected({ vault, catalog, health, onHealth, reconnecting, onEntry, onReconnect, onConnect, onWeb, onBrowse }: VaultConnectedProps) {
    const theme = useTheme()
    const t = useTranslations('mobileConnectors')
    const usedBy = useUsedBy(vault)
    if (vault.entries.length === 0 && !health) return <EmptyConnected title={t('connected.emptyVault')} body={t('connected.emptyVaultBody')} onBrowse={onBrowse} />
    const broken = vault.entries.filter(entry => entry.kind === 'service' && entry.state === 'signedOut')
    const apps = vault.entries.filter(entry => entry.kind === 'service' && entry.state !== 'signedOut')
    const others = vault.entries.filter(entry => entry.kind !== 'service')
    return (
        <View style={{ gap: spacing.xl }}>
            {broken.length > 0 && (
                <View>
                    <SectionHeading title={t('connected.toFix')} />
                    <View style={{ gap: spacing.md }}>
                        {broken.map(entry => (
                            <RepairCard key={entry.id} entry={entry} connector={asConnector(entry, catalog)} usedBy={usedBy(entry)} onOpen={() => onEntry(entry)} onReconnect={() => onReconnect(entry)} />
                        ))}
                    </View>
                </View>
            )}
            {(apps.length > 0 || health) && (
                <View>
                    <SectionHeading title={t('connected.apps')} />
                    <Card>
                        {health && <ConnectorRow connector={health.connector} state={{ action: 'open', detail: { text: usedBy(health.access), tone: 'muted' } }} onPress={onHealth} />}
                        {apps.map((entry, index) => (
                            <Fragment key={entry.id}>
                                {(index > 0 || health) && <Separator inset={ROW_INSET} />}
                                <ConnectorRow
                                    connector={asConnector(entry, catalog)}
                                    busy={reconnecting === entry.id}
                                    state={entry.state === 'toConnect' ? { action: 'add', detail: { text: t('row.toConnect'), tone: 'muted' } } : { action: 'open', detail: { text: t('connected.usedBy', { account: entry.account ?? entry.name, coworkers: usedBy(entry) }), tone: 'muted' } }}
                                    onPress={() => (entry.state === 'toConnect' ? onConnect(entry) : onEntry(entry))}
                                />
                            </Fragment>
                        ))}
                    </Card>
                </View>
            )}
            {others.length > 0 && (
                <View>
                    <SectionHeading title={t('connected.serversAndKeys')} />
                    <Card>
                        {others.map((entry, index) => (
                            <Fragment key={entry.id}>
                                {index > 0 && <Separator inset={ROW_INSET} />}
                                <OtherRow entry={entry} usedBy={usedBy(entry)} onOpen={entry.kind === 'secret' && !entry.api ? () => onEntry(entry) : undefined} />
                            </Fragment>
                        ))}
                    </Card>
                </View>
            )}
            <Pressable onPress={onWeb} accessibilityRole="link" style={({ pressed }) => ({ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: spacing.md, opacity: pressed ? 0.6 : 1 })}>
                <AppText variant="footnote" tone="muted">
                    {t('connected.addOnWeb', { host: webHost })}
                </AppText>
                <Icon name="arrow-up-right" size={13} color={theme.mutedForeground} />
            </Pressable>
        </View>
    )
}
