import type { ServiceCategory } from '@rerun/contracts'
import { useMemo, useState, type ReactNode } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { BOTTOM_SEARCH_HEIGHT, BottomSearchBar } from '@/components/ui/BottomSearchBar'
import { CoworkerAvatar } from '@/components/ui/CoworkerAvatar'
import { EdgeFade } from '@/components/ui/EdgeFade'
import { GLASS_BUTTON_SIZE, GlassButton } from '@/components/ui/GlassButton'
import { GlassSurface } from '@/components/ui/GlassSurface'
import { Icon } from '@/components/ui/Icon'
import { PillButton } from '@/components/ui/PillButton'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { Skeleton } from '@/components/ui/Skeleton'
import { useTheme } from '@/theme/theme'
import type { Coworker } from '@/types/coworker'
import { spacing } from '@/theme/tokens'

import { connectorSections, featuredConnectors, searchConnectors, SECTION_PREVIEW, type Connector, type RowState } from './connectors-model'
import { ConnectorList, FeaturedList } from './ConnectorRow'

export const PAGE_GUTTER = 20
export const PAGE_MAX_WIDTH = 640
const DISC = 56
const PILL = 34
const PILL_OVERLAP = 10

export type ConnectorsTab = 'available' | 'connected'

export type ConnectorsCoworker = Pick<Coworker, 'id' | 'kind' | 'name' | 'status'>

export function PageTitle({ children }: { children: string }) {
    return (
        <AppText accessibilityRole="header" style={{ fontSize: 32, lineHeight: 38, letterSpacing: -0.8, paddingHorizontal: 2 }} medium>
            {children}
        </AppText>
    )
}

export function SectionHeading({ title, onSeeAll }: { title: string; onSeeAll?: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileConnectors')
    return (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingHorizontal: spacing.xs + 2, paddingBottom: spacing.md }}>
            <AppText accessibilityRole="header" style={{ flexShrink: 1, fontSize: 20, lineHeight: 26, letterSpacing: -0.3 }} medium>
                {title}
            </AppText>
            {onSeeAll && (
                <Pressable onPress={onSeeAll} accessibilityRole="button" accessibilityLabel={`${t('seeAll')}, ${title}`} hitSlop={8} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, height: 32, opacity: pressed ? 0.6 : 1 })}>
                    <AppText variant="callout" tone="muted">
                        {t('seeAll')}
                    </AppText>
                    <Icon name="chevron-right" size={13} color={theme.mutedForeground} />
                </Pressable>
            )}
        </View>
    )
}

// The header of a page of the screen: the back button on glass and, opened from a coworker, its face
// in a glass disc over its name, as a conversation's header.
export function ConnectorsHeader({ coworker, onBack, height }: { coworker: ConnectorsCoworker | null; onBack?: () => void; height: number }) {
    const t = useTranslations('mobileConnectors')
    const insets = useSafeAreaInsets()
    return (
        <>
            <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0 }}>
                <EdgeFade edge="top" height={insets.top + (height || spacing.lg)} solid={insets.top} />
            </View>
            <View style={{ position: 'absolute', top: insets.top + spacing.xs, left: spacing.lg, right: spacing.lg, height }}>
                {onBack && <GlassButton symbol="chevron-left" label={t('back')} onPress={onBack} />}
                {coworker && (
                    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: GLASS_BUTTON_SIZE + spacing.sm, right: GLASS_BUTTON_SIZE + spacing.sm, alignItems: 'center' }}>
                        <GlassSurface glassEffectStyle="regular" style={{ width: DISC, height: DISC, borderRadius: DISC / 2, alignItems: 'center', justifyContent: 'center' }}>
                            <CoworkerAvatar coworker={coworker} size={40} animated={false} facing="right" />
                        </GlassSurface>
                        <GlassSurface glassEffectStyle="regular" style={{ marginTop: -PILL_OVERLAP, height: PILL, maxWidth: '100%', borderRadius: PILL / 2, paddingHorizontal: spacing.lg, justifyContent: 'center' }}>
                            <AppText variant="headline" numberOfLines={1}>
                                {coworker.name}
                            </AppText>
                        </GlassSurface>
                    </View>
                )}
            </View>
        </>
    )
}

export const headerHeight = (coworker: ConnectorsCoworker | null) => (coworker ? DISC - PILL_OVERLAP + PILL : GLASS_BUTTON_SIZE)

function CatalogSkeleton() {
    return (
        <View style={{ gap: spacing.md }}>
            {[0, 1, 2].map(index => (
                <Skeleton key={index} style={{ height: 64, borderRadius: 24 }} />
            ))}
        </View>
    )
}

function NoMatch({ query, onAskRerun, onAskChief }: { query: string; onAskRerun: (() => void) | null; onAskChief: (() => void) | null }) {
    const theme = useTheme()
    const t = useTranslations('mobileConnectors.noMatch')
    return (
        <View style={{ alignItems: 'center', gap: spacing.md, paddingTop: spacing.xl, paddingHorizontal: spacing.lg }}>
            <View style={{ width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.card }}>
                <Icon name="search" size={24} color={theme.mutedForeground} />
            </View>
            <AppText variant="headline" style={{ textAlign: 'center', fontSize: 18, lineHeight: 24 }}>
                {t('title', { query })}
            </AppText>
            <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                {t('body')}
            </AppText>
            <View style={{ alignSelf: 'stretch', gap: spacing.sm, marginTop: spacing.xs }}>
                {onAskRerun && <PillButton label={t('askRerun')} onPress={onAskRerun} />}
                {onAskChief && <PillButton label={t('askChief')} variant="secondary" onPress={onAskChief} />}
            </View>
        </View>
    )
}

// A server or a key the catalog does not have, added from the Vault's door.
function OwnApp({ onPress }: { onPress: () => void }) {
    const t = useTranslations('mobileConnectors.own')
    return <PillButton label={t('open')} variant="secondary" onPress={onPress} />
}

function MissingApp({ onPress }: { onPress: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileConnectors')
    return (
        <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ alignSelf: 'center', flexDirection: 'row', gap: 6, height: 40, alignItems: 'center', paddingHorizontal: spacing.md, opacity: pressed ? 0.6 : 1 })}>
            <AppText variant="callout" tone="muted">
                {t('missing')}
            </AppText>
            <AppText variant="callout" medium style={{ color: theme.brandText }}>
                {t('missingAction')}
            </AppText>
        </Pressable>
    )
}

type ConnectorsScreenProps = {
    coworker: ConnectorsCoworker | null
    connectors: Connector[] | null
    failed: boolean
    rowStateOf: (connector: Connector) => RowState
    busySlug?: string | null
    // The member may not add here (a coworker whose Box they do not manage): every row stays greyed.
    locked?: boolean
    // The Connected tab; `browse` goes back to the apps to add.
    connected: (browse: () => void) => ReactNode
    initialTab?: ConnectorsTab
    onOpen: (connector: Connector) => void
    onSeeAll: (category: ServiceCategory) => void
    onRetry: () => void
    onAskRerun: (() => void) | null
    onAskChief: (() => void) | null
    // From the Vault: a server or a key of one's own.
    onAddOwn?: (() => void) | null
    // None in a tab of the Home: the title goes up where the back button was.
    onBack?: () => void
}

// "Vault and connectors": search at the bottom, Available / Connected, the featured apps then one section
// per category. The same screen from the menu (the workspace's Vault) and from a coworker's apps.
export function ConnectorsScreen({ coworker, connectors, failed, rowStateOf, busySlug = null, locked = false, connected, initialTab = 'available', onOpen, onSeeAll, onRetry, onAskRerun, onAskChief, onAddOwn = null, onBack }: ConnectorsScreenProps) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileConnectors')
    const tCategory = useTranslations('mobileConnectors.categories')
    const [tab, setTab] = useState<ConnectorsTab>(initialTab)
    const [query, setQuery] = useState('')
    const asked = query.trim()
    const searching = asked.length > 0
    const header = onBack || coworker ? headerHeight(coworker) : 0
    const top = insets.top + spacing.xs + header + spacing.lg
    const results = useMemo(() => (connectors && searching ? searchConnectors(connectors, asked) : []), [connectors, searching, asked])
    const featured = useMemo(() => (connectors ? featuredConnectors(connectors) : []), [connectors])
    const sections = useMemo(() => (connectors ? connectorSections(connectors) : []), [connectors])
    const connectedOf = (connector: Connector) => {
        const action = rowStateOf(connector).action
        return action === 'added' || action === 'open'
    }

    const available = () => {
        if (!connectors)
            return failed ? (
                <View style={{ alignItems: 'center', gap: spacing.md, paddingTop: spacing.xl }}>
                    <AppText variant="body" tone="muted">
                        {t('loadFailed')}
                    </AppText>
                    <PillButton label={t('retry')} variant="secondary" onPress={onRetry} />
                </View>
            ) : (
                <CatalogSkeleton />
            )
        if (searching)
            return results.length > 0 ? (
                <View>
                    <SectionHeading title={t('results', { count: results.length })} />
                    <ConnectorList connectors={results} stateOf={rowStateOf} busySlug={busySlug} disabled={locked} onOpen={onOpen} />
                </View>
            ) : (
                <View style={{ gap: spacing.md }}>
                    <NoMatch query={asked} onAskRerun={onAskRerun} onAskChief={onAskChief} />
                    {onAddOwn && <OwnApp onPress={onAddOwn} />}
                </View>
            )
        return (
            <>
                {featured.length > 0 && (
                    <View>
                        <SectionHeading title={t('featured')} />
                        <FeaturedList connectors={featured} connectedOf={connectedOf} onOpen={onOpen} />
                    </View>
                )}
                {sections.map(section => (
                    <View key={section.category}>
                        <SectionHeading title={tCategory(section.category)} onSeeAll={section.connectors.length > SECTION_PREVIEW ? () => onSeeAll(section.category) : undefined} />
                        <ConnectorList connectors={section.connectors.slice(0, SECTION_PREVIEW)} stateOf={rowStateOf} busySlug={busySlug} disabled={locked} onOpen={onOpen} />
                    </View>
                ))}
                {onAddOwn && <OwnApp onPress={onAddOwn} />}
                {onAskRerun && <MissingApp onPress={onAskRerun} />}
            </>
        )
    }

    return (
        <View style={{ flex: 1, backgroundColor: theme.background }}>
            <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingTop: top, paddingBottom: insets.bottom + BOTTOM_SEARCH_HEIGHT + spacing.xxl, paddingHorizontal: PAGE_GUTTER }}>
                <View style={{ width: '100%', maxWidth: PAGE_MAX_WIDTH, alignSelf: 'center', gap: spacing.xl }}>
                    <View style={{ gap: spacing.lg }}>
                        <PageTitle>{coworker ? t('coworkerTitle') : t('title')}</PageTitle>
                        {!searching && (
                            <SegmentedControl
                                options={[
                                    { value: 'available', label: t('tabs.available') },
                                    { value: 'connected', label: t('tabs.connected') },
                                ]}
                                value={tab}
                                onChange={setTab}
                            />
                        )}
                    </View>
                    {searching || tab === 'available' ? available() : connected(() => setTab('available'))}
                </View>
            </ScrollView>
            <BottomSearchBar value={query} onChangeText={setQuery} placeholder={t('search')} inset={PAGE_GUTTER} />
            <ConnectorsHeader coworker={coworker} onBack={onBack} height={header} />
        </View>
    )
}
