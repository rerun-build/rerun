import { Fragment, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Card, Separator } from '@/components/ui/GroupedList'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { Icon } from '@/components/ui/Icon'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

import type { Connector, RowState } from './connectors-model'
import { ConnectorLogo } from './ConnectorLogo'

const ROW_LOGO = 40
const ROW_GAP = 14
export const ROW_INSET = spacing.lg + ROW_LOGO + ROW_GAP

// The row's end: an icon or one plain button, never a column of words.
function RowEnd({ state, busy }: { state: RowState; busy: boolean }) {
    const theme = useTheme()
    const t = useTranslations('mobileConnectors.row')
    const brandText = theme.brandText
    if (busy) return <ActivityIndicator color={theme.mutedForeground} />
    if (state.action === 'added') return <GlassStatus size="sm" label={t('added')} />
    if (state.action === 'open') return <Icon name="chevron-right" size={14} color={theme.mutedForeground} />
    if (state.action === 'reconnect')
        return (
            <View style={{ height: 32, paddingHorizontal: spacing.md, borderRadius: radius.pill, justifyContent: 'center', backgroundColor: theme.muted }}>
                <AppText variant="callout" medium style={{ color: brandText }}>
                    {t('reconnect')}
                </AppText>
            </View>
        )
    return (
        <View accessibilityLabel={t('add')} style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.muted }}>
            <Icon name="plus" size={17} bold color={brandText} />
        </View>
    )
}

// `logo` stands in for the catalog's. `aside` is a word at the end of the name's line, what it costs.
export function ConnectorRow({ connector, logo, aside, state, busy = false, disabled = false, onPress }: { connector: Pick<Connector, 'name' | 'icon'>; logo?: ReactNode; aside?: string; state: RowState; busy?: boolean; disabled?: boolean; onPress: () => void }) {
    const theme = useTheme()
    return (
        <Pressable
            onPress={onPress}
            disabled={disabled || busy}
            accessibilityRole="button"
            accessibilityLabel={[connector.name, state.detail?.text, aside].filter(Boolean).join(', ')}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: ROW_GAP, minHeight: 64, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: pressed ? theme.muted : 'transparent', opacity: disabled ? 0.45 : 1 })}
        >
            {logo ?? <ConnectorLogo app={connector} size={ROW_LOGO} />}
            <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <AppText numberOfLines={1} style={{ flex: 1, fontSize: 17, lineHeight: 22, letterSpacing: -0.2 }}>
                        {connector.name}
                    </AppText>
                    {aside && (
                        <AppText variant="footnote" tone="muted" numberOfLines={1}>
                            {aside}
                        </AppText>
                    )}
                </View>
                {state.detail && (
                    <AppText variant="footnote" tone={state.detail.tone} numberOfLines={1}>
                        {state.detail.text}
                    </AppText>
                )}
            </View>
            <RowEnd state={state} busy={busy} />
        </Pressable>
    )
}

export function ConnectorList({ connectors, stateOf, busySlug = null, disabled = false, onOpen }: { connectors: Connector[]; stateOf: (connector: Connector) => RowState; busySlug?: string | null; disabled?: boolean; onOpen: (connector: Connector) => void }) {
    const t = useTranslations('mobileConnectors.activation')
    return (
        <Card>
            {connectors.map((connector, index) => {
                const state = stateOf(connector)
                const onRequest = connector.needsTeamActivation && state.action === 'add'
                return (
                    <Fragment key={connector.slug}>
                        {index > 0 && <Separator inset={ROW_INSET} />}
                        <ConnectorRow connector={connector} aside={onRequest ? t('badge') : undefined} state={onRequest ? { ...state, action: 'open' } : state} busy={busySlug === connector.slug} disabled={disabled} onPress={() => onOpen(connector)} />
                    </Fragment>
                )
            })}
        </Card>
    )
}

// A featured app: its name and its line, the big logo at the end.
function FeaturedRow({ connector, connected, onPress }: { connector: Connector; connected: boolean; onPress: () => void }) {
    const theme = useTheme()
    return (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={connector.name} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.lg, paddingHorizontal: 18, paddingVertical: spacing.lg, backgroundColor: pressed ? theme.muted : 'transparent' })}>
            <View style={{ flex: 1, minWidth: 0, gap: spacing.xs }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <AppText numberOfLines={1} style={{ flexShrink: 1, fontSize: 18, lineHeight: 23, letterSpacing: -0.3 }} medium>
                        {connector.name}
                    </AppText>
                    {connected && <GlassStatus size="xs" />}
                </View>
                <AppText variant="callout" tone="muted" numberOfLines={3}>
                    {connector.summary}
                </AppText>
            </View>
            <ConnectorLogo app={connector} size={56} />
        </Pressable>
    )
}

export function FeaturedList({ connectors, connectedOf, onOpen }: { connectors: Connector[]; connectedOf: (connector: Connector) => boolean; onOpen: (connector: Connector) => void }) {
    return (
        <Card>
            {connectors.map((connector, index) => (
                <Fragment key={connector.slug}>
                    {index > 0 && <Separator inset={18} />}
                    <FeaturedRow connector={connector} connected={connectedOf(connector)} onPress={() => onOpen(connector)} />
                </Fragment>
            ))}
        </Card>
    )
}
