import { SERVICE_CATEGORIES, type ServiceCategory, type ServiceSearchResultView } from '@rerun/contracts'
import { Fragment, useEffect, useRef } from 'react'
import { ScrollView, View, type ScrollViewInstance } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { usePaneInsets } from '@/components/layout/PaneSize'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { GlassButton } from '@/components/ui/GlassButton'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { Card, Section, Separator } from '@/components/ui/GroupedList'
import { SearchField } from '@/components/ui/SearchField'
import { Skeleton } from '@/components/ui/Skeleton'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

import { AppIcon } from './CoworkerApps'
import { LoadFailed } from './CoworkerPage'

const ROW_ICON = 36
// How close to the bottom of the list the next page of the catalog is asked for.
const END_THRESHOLD = 600

type AppCatalogProps = {
    name: string
    // Null while on its way.
    services: ServiceSearchResultView[] | null
    failed?: boolean
    query: string
    onQuery: (query: string) => void
    addingSlug: string | null
    // The caller cannot change the coworker's apps: every Add stays greyed.
    locked?: boolean
    // The next page of the catalog is on its way.
    loadingMore?: boolean
    onEndReached?: () => void
    onAdd: (service: ServiceSearchResultView) => void
    onBack: () => void
}

function byCategory(services: ServiceSearchResultView[]): [string, ServiceSearchResultView[]][] {
    const groups = new Map<string, ServiceSearchResultView[]>()
    for (const service of services) groups.set(service.category, [...(groups.get(service.category) ?? []), service])
    return [...groups]
}

const categoryOf = (category: string): ServiceCategory => ((SERVICE_CATEGORIES as readonly string[]).includes(category) ? (category as ServiceCategory) : 'other')

function Added() {
    const t = useTranslations('mobileCoworker.catalog')
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <GlassStatus size="xs" />
            <AppText variant="footnote" tone="muted">
                {t('added')}
            </AppText>
        </View>
    )
}

function CatalogRow({ service, adding, busy, onAdd }: { service: ServiceSearchResultView; adding: boolean; busy: boolean; onAdd: () => void }) {
    const t = useTranslations('mobileCoworker.catalog')
    const tApps = useTranslations('mobileCoworker.apps')
    // Added, then left before its sign-in: the app waits on the coworker for it.
    const label = service.installStatus === 'needs_auth' ? tApps('connect') : t('add')
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md }}>
            <AppIcon app={service} size={ROW_ICON} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <AppText variant="body" medium numberOfLines={1}>
                    {service.name}
                </AppText>
                <AppText variant="footnote" tone="muted" numberOfLines={2}>
                    {service.summary}
                </AppText>
            </View>
            {service.installed ? <Added /> : <Button label={label} variant="outline" size="sm" loading={adding} disabled={busy} onPress={onAdd} />}
        </View>
    )
}

function CatalogSkeleton({ rows = 4 }: { rows?: number }) {
    return (
        <Card>
            {[0, 1, 2, 3].slice(0, rows).map(index => (
                <Fragment key={index}>
                    {index > 0 && <Separator inset={spacing.lg + ROW_ICON + spacing.md} />}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md }}>
                        <Skeleton style={{ width: ROW_ICON, height: ROW_ICON }} />
                        <View style={{ gap: 6 }}>
                            <Skeleton style={{ width: [110, 80, 130, 95][index], height: 14 }} />
                            <Skeleton style={{ width: [200, 170, 190, 150][index], height: 12 }} />
                        </View>
                    </View>
                </Fragment>
            ))}
        </Card>
    )
}

// The catalog a coworker takes its apps from: what it already has is marked, the rest is one touch away.
export function AppCatalog({ name, services, failed, query, onQuery, addingSlug, locked = false, loadingMore = false, onEndReached, onAdd, onBack }: AppCatalogProps) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const topBar = usePaneInsets({ clearWindowControls: true })
    const t = useTranslations('mobileCoworker.catalog')
    const tCategory = useTranslations('mobileCoworker.catalog.categories')
    const scroller = useRef<ScrollViewInstance>(null)
    const searching = query.trim().length > 0
    const busy = addingSlug !== null || locked

    const rows = (list: ServiceSearchResultView[]) =>
        list.map((service, index) => (
            <Fragment key={service.slug}>
                {index > 0 && <Separator inset={spacing.lg + ROW_ICON + spacing.md} />}
                <CatalogRow service={service} adding={addingSlug === service.slug} busy={busy} onAdd={() => onAdd(service)} />
            </Fragment>
        ))

    const content = () => {
        if (!services) return failed ? <LoadFailed /> : <CatalogSkeleton />
        if (services.length === 0) {
            return (
                <AppText variant="body" tone="muted" style={{ textAlign: 'center', paddingVertical: spacing.xxl }}>
                    {searching ? t('noMatch', { query: query.trim() }) : t('empty')}
                </AppText>
            )
        }
        if (searching) return <Card>{rows(services)}</Card>
        return byCategory(services).map(([category, list]) => (
            <Section key={category} title={tCategory(categoryOf(category))}>
                {rows(list)}
            </Section>
        ))
    }

    // A new search starts from its first answer, not where the previous list was scrolled to.
    useEffect(() => {
        scroller.current?.scrollTo({ y: 0, animated: false })
    }, [query])

    return (
        <View style={{ flex: 1, backgroundColor: theme.background, paddingTop: insets.top + spacing.xs }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.md, paddingLeft: spacing.lg + topBar.left, paddingRight: spacing.lg + topBar.right }}>
                <GlassButton symbol="chevron-left" label={t('back')} onPress={onBack} />
                <SearchField value={query} onChangeText={onQuery} placeholder={t('search')} />
            </View>
            <ScrollView
                ref={scroller}
                scrollEventThrottle={64}
                onScroll={({ nativeEvent: { layoutMeasurement, contentOffset, contentSize } }) => {
                    if (!searching && layoutMeasurement.height + contentOffset.y >= contentSize.height - END_THRESHOLD) onEndReached?.()
                }}
                keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: insets.bottom + spacing.xl, gap: spacing.xl }}>
                <AppText variant="title" style={{ paddingHorizontal: spacing.xs }}>
                    {t('title', { name })}
                </AppText>
                {content()}
                {loadingMore && !searching ? <CatalogSkeleton rows={2} /> : null}
            </ScrollView>
        </View>
    )
}
