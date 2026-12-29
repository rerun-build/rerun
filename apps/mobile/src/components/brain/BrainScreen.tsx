import type { BrainFileMeta, BrainOverview, BrainPageSummary } from '@rerun/contracts'
import { router } from 'expo-router'
import * as Sharing from 'expo-sharing'
import { useEffect, useLayoutEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { Alert, Pressable, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { useTranslations } from 'use-intl'

import { downloadBrainPages, fetchSharedTables, seedBrain } from '@/api/brain'
import { ApiError } from '@/api/client'
import { filesInBox, matches, pagesInBox, pagesTab } from '@/components/brain/brain-model'
import { BRAIN, BrainHeader, BrainScroll, BrainSectionHeader, EmptyState, PageIcon, RowCount, TreeRow } from '@/components/brain/BrainParts'
import { openSharedFile, SharedFolder, useImportFiles } from '@/components/brain/SharedFolder'
import { useCaller } from '@/auth/useCaller'
import { useBrain, useBrainRead } from '@/components/brain/useBrain'
import { useReloadOnReturn } from '@/lib/reload-on-return'
import { AttachSheetScope } from '@/components/chat/attach/AttachPanel'
import { useInTab } from '@/components/layout/InTab'
import { usePaneSize } from '@/components/layout/PaneSize'
import { AppText } from '@/components/ui/AppText'
import { BOTTOM_SEARCH_HEIGHT, BottomSearchBar, TAB_BAR_GAP } from '@/components/ui/BottomSearchBar'
import { CountBadge } from '@/components/ui/CountBadge'
import { CircleTrigger, MenuItem, MenuSection, NativeMenu } from '@/components/ui/NativeMenu'
import { Icon, type IconName } from '@/components/ui/Icon'
import { PillButton } from '@/components/ui/PillButton'
import { Skeleton } from '@/components/ui/Skeleton'
import { TextField } from '@/components/ui/TextField'
import { GlassSurface } from '@/components/ui/GlassSurface'
import { offsetFromStart, offsetOfPage } from '@/lib/reading-direction'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

export type BrainTab = 'pages' | 'skills' | 'files' | 'data'

const TABS: { id: BrainTab; icon: IconName }[] = [
    { id: 'pages', icon: 'file-text' },
    { id: 'skills', icon: 'layers' },
    { id: 'files', icon: 'folder' },
    { id: 'data', icon: 'database' },
]

const SEED_POLL_MS = 5000

type Ready = Extract<BrainOverview, { available: true }>

// The web's Brain laid out like Notion on iOS: its four tabs on the line of the back button, a swipe
// to the next one, the tree of pages, the search at the bottom beside the compose button.
export function BrainScreen() {
    return (
        <AttachSheetScope>
            <Brain />
        </AttachSheetScope>
    )
}

function Brain() {
    const t = useTranslations('mobileBrain')
    const brain = useBrain()
    const inTab = useInTab()
    // The pane the stack is drawn in: the detail column beside the list on an iPad.
    const { width } = usePaneSize()
    const [tab, setTab] = useState<BrainTab>('pages')
    const [query, setQuery] = useState('')
    const [seeding, setSeeding] = useState(false)
    const pager = useRef<ComponentRef<typeof ScrollView>>(null)
    const caller = useCaller()
    const tCommon = useTranslations('mobileCommon')
    const overview = brain.value
    const ready = overview?.available ? overview : null
    const empty = ready !== null && ready.pages.length === 0

    const [exporting, setExporting] = useState(false)
    const downloadAll = async () => {
        if (!caller || exporting) return
        setExporting(true)
        try {
            await Sharing.shareAsync(await downloadBrainPages(caller), { mimeType: 'application/zip', UTI: 'public.zip-archive' })
        } catch (err) {
            Alert.alert(err instanceof ApiError ? err.message : tCommon('errors.generic'))
        } finally {
            setExporting(false)
        }
    }

    // While Rerun reads the website, the Brain is read again until its pages land.
    const reload = brain.reload
    // A tab stays mounted: what the coworkers added meanwhile is read when it comes back on top.
    useReloadOnReturn(reload)
    useEffect(() => {
        if (!seeding || !empty) return
        const timer = setInterval(() => void reload(), SEED_POLL_MS)
        return () => clearInterval(timer)
    }, [seeding, empty, reload])

    // The column grows or shrinks (the iPad's rail folded, the window resized): the pager moves with it,
    // or it would show the edge of the tab before.
    const openTab = useRef(tab)
    useLayoutEffect(() => {
        openTab.current = tab
    })
    useEffect(() => {
        pager.current?.scrollTo({ x: offsetOfPage(TABS.findIndex(entry => entry.id === openTab.current), width, TABS.length), animated: false })
    }, [width])

    const goTo = (next: BrainTab) => {
        setTab(next)
        pager.current?.scrollTo({ x: offsetOfPage(TABS.findIndex(entry => entry.id === next), width, TABS.length), animated: true })
    }
    const importFiles = useImportFiles('', () => goTo('files'))
    const onPaged = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        const index = Math.round(offsetFromStart(event.nativeEvent) / width)
        const next = TABS[index]?.id
        if (next && next !== tab) setTab(next)
    }

    const searching = ready !== null && query.trim().length > 0
    const showTabs = ready !== null && !empty

    return (
        <View style={{ flex: 1 }}>
            {!overview && <BrainSkeleton />}
            {overview && !overview.available && (
                <BrainScroll>
                    <EmptyState icon="brain" title={t(overview.reason === 'no_machine' ? 'noMachine' : 'outdated')} />
                </BrainScroll>
            )}
            {empty && (seeding ? <SeedingBrain /> : <EmptyBrain onSeeded={() => setSeeding(true)} />)}
            {showTabs && searching && (
                <BrainScroll bottom={BOTTOM_SEARCH_HEIGHT + TAB_BAR_GAP}>
                    <SearchResults brain={ready} query={query} />
                </BrainScroll>
            )}
            {showTabs && !searching && (
                <ScrollView
                    ref={pager}
                    horizontal
                    pagingEnabled
                    showsHorizontalScrollIndicator={false}
                    onMomentumScrollEnd={onPaged}
                    keyboardShouldPersistTaps="handled"
                    // Back from a search (or turned), the pager comes back on the tab the header shows.
                    onLayout={() => pager.current?.scrollTo({ x: offsetOfPage(TABS.findIndex(entry => entry.id === tab), width, TABS.length), animated: false })}
                >
                    {TABS.map(entry => (
                        <View key={entry.id} style={{ width }}>
                            <BrainScroll bottom={BOTTOM_SEARCH_HEIGHT + TAB_BAR_GAP}>
                                {entry.id === 'pages' && <PagesTab brain={ready} />}
                                {entry.id === 'skills' && <SkillsTab brain={ready} />}
                                {entry.id === 'files' && <SharedFolder path="" depth={0} />}
                                {entry.id === 'data' && <DataTab />}
                            </BrainScroll>
                        </View>
                    ))}
                </ScrollView>
            )}

            <BrainHeader onBack={inTab ? undefined : () => router.back()} title={showTabs ? undefined : t('title')} center={showTabs ? <BrainTabs tab={tab} onTab={goTo} /> : undefined} />

            {showTabs && (
                <BottomSearchBar
                    value={query}
                    onChangeText={setQuery}
                    placeholder={t('search')}
                    inset={BRAIN.gutter}
                    trailing={
                        <NativeMenu glass="circle" label={t('compose')} trigger={<CircleTrigger symbol="pencil" />}>
                            <MenuItem label={t('newPage')} icon="file-text" onPress={() => router.push('/brain/new-page')} />
                            {ready.skillsAvailable && <MenuItem label={t('createSkill')} icon="layers" onPress={() => router.push('/brain/new-skill')} />}
                            <MenuItem label={t('importFiles')} icon="upload" onPress={importFiles.open} />
                            <MenuSection>
                                <MenuItem label={t('downloadAllPages')} icon="download" disabled={exporting} onPress={() => void downloadAll()} />
                            </MenuSection>
                        </NativeMenu>
                    }
                />
            )}
        </View>
    )
}

// The open tab a pill with its name, the others an icon each.
function BrainTabs({ tab, onTab }: { tab: BrainTab; onTab: (tab: BrainTab) => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileBrain.tabs')
    return (
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {TABS.map(entry => {
                const on = entry.id === tab
                return (
                    <Pressable key={entry.id} onPress={() => onTab(entry.id)} accessibilityRole="tab" accessibilityLabel={t(entry.id)} accessibilityState={{ selected: on }}>
                        <GlassSurface isInteractive style={{ height: 44, minWidth: 44, borderRadius: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: on ? spacing.lg : 0, overflow: 'hidden' }}>
                            <Icon name={entry.icon} size={18} color={on ? theme.foreground : theme.mutedForeground} />
                            {on && (
                                <AppText variant="callout" medium numberOfLines={1}>
                                    {t(entry.id)}
                                </AppText>
                            )}
                        </GlassSurface>
                    </Pressable>
                )
            })}
        </View>
    )
}

const openPage = (slug: string) => router.push({ pathname: '/brain/page/[slug]', params: { slug } })

function PagesTab({ brain }: { brain: Ready }) {
    const t = useTranslations('mobileBrain')
    const theme = useTheme()
    const [open, setOpen] = useState<string[]>([])
    const toggle = (id: string) => setOpen(current => (current.includes(id) ? current.filter(entry => entry !== id) : [...current, id]))
    const tab = pagesTab(brain.pages, brain.boxes)
    return (
        <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: BRAIN.gutter, paddingTop: spacing.xs }}>
                {tab.recent.map(page => (
                    <RecentCard key={page.slug} page={page} />
                ))}
            </ScrollView>
            <View style={{ paddingTop: spacing.md }}>
                <TreeRow icon="inbox" title={t('proposals')} onPress={() => router.push('/brain/proposals')} trailing={brain.openProposals > 0 ? <CountBadge count={brain.openProposals} /> : undefined} />
            </View>

            <BrainSectionHeader title={t('everyone')} onAdd={() => router.push('/brain/new-page')} addLabel={t('newPage')} />
            {tab.cards.map(page => (
                <TreeRow key={page.slug} leading={<PageIcon type={page.type} />} title={page.title} onPress={() => openPage(page.slug)} restricted={!!page.access} />
            ))}
            {tab.products.length > 0 && (
                <>
                    <TreeRow icon="box" title={t('products')} expandable open={open.includes('products')} onToggle={() => toggle('products')} trailing={<RowCount count={tab.products.length} />} />
                    {open.includes('products') && tab.products.map(page => <TreeRow key={page.slug} depth={1} leading={<PageIcon type={page.type} />} title={page.title} onPress={() => openPage(page.slug)} restricted={!!page.access} />)}
                </>
            )}
            {tab.others.map(page => (
                <TreeRow key={page.slug} leading={<PageIcon type={page.type} />} title={page.title} onPress={() => openPage(page.slug)} restricted={!!page.access} />
            ))}

            {brain.boxes.length > 0 && <BrainSectionHeader title={t('boxes')} />}
            {brain.boxes.map(box => {
                const pages = pagesInBox(brain.pages, brain.boxes, box.id)
                const files = filesInBox(brain.files, box.id)
                const isOpen = open.includes(`box-${box.id}`)
                return (
                    <View key={box.id}>
                        <TreeRow icon="box" title={box.name ?? t('untitledBox')} expandable open={isOpen} onToggle={() => toggle(`box-${box.id}`)} onPress={() => router.push({ pathname: '/brain/box/[id]', params: { id: box.id } })} trailing={<RowCount count={pages.length + files.length} />} />
                        {isOpen && pages.map(page => <TreeRow key={page.slug} depth={1} leading={<PageIcon type={page.type} />} title={page.title} onPress={() => openPage(page.slug)} restricted={!!page.access} />)}
                        {isOpen && files.map(file => <FileRow key={file.path} file={file} depth={1} />)}
                    </View>
                )
            })}

            <BrainSectionHeader title={t('sharedOutside')} />
            <TreeRow icon="globe" title={t('published')} onPress={() => router.push('/brain/published')} />
            <View style={{ height: spacing.lg, backgroundColor: theme.background }} />
        </>
    )
}

export function FileRow({ file, depth }: { file: Pick<BrainFileMeta, 'path' | 'kind'>; depth: number }) {
    const name = file.path.split('/').filter(Boolean).pop() ?? file.path
    return <TreeRow depth={depth} icon={file.kind === 'dir' ? 'folder' : 'file'} title={name} onPress={() => (file.kind === 'dir' ? router.push({ pathname: '/brain/files', params: { path: file.path } }) : openSharedFile(file.path))} />
}

function RecentCard({ page }: { page: BrainPageSummary }) {
    const theme = useTheme()
    return (
        <Pressable onPress={() => openPage(page.slug)} accessibilityRole="button" accessibilityLabel={page.title} style={({ pressed }) => ({ width: 124, height: 108, borderRadius: 16, borderCurve: 'continuous', borderWidth: 1, borderColor: theme.border, backgroundColor: theme.card, overflow: 'hidden', opacity: pressed ? 0.7 : 1 })}>
            <View style={{ height: 36, backgroundColor: theme.muted }} />
            <View style={{ flex: 1, marginTop: -14, paddingHorizontal: spacing.md, paddingBottom: 10, justifyContent: 'space-between' }}>
                <PageIcon type={page.type} size={22} />
                <AppText variant="footnote" medium numberOfLines={2}>
                    {page.title}
                </AppText>
            </View>
        </Pressable>
    )
}

function SkillsTab({ brain }: { brain: Ready }) {
    const t = useTranslations('mobileBrain')
    const theme = useTheme()
    if (!brain.skillsAvailable) return <EmptyState icon="layers" title={t('outdated')} />
    return (
        <View style={{ paddingTop: spacing.sm }}>
            {brain.skills.map(skill => (
                <TreeRow key={skill.slug} icon="layers" title={skill.name} onPress={() => router.push({ pathname: '/brain/skill/[slug]', params: { slug: skill.slug } })} trailing={skill.audience === null ? <Icon name="users" size={15} color={theme.mutedForeground} /> : undefined} />
            ))}
            <TreeRow icon="share" title={t('shareSkill')} faint onPress={() => router.push('/brain/share-skill')} />
        </View>
    )
}

function DataTab() {
    const t = useTranslations('mobileBrain')
    const tables = useBrainRead('tables', fetchSharedTables)
    if (!tables.value) return tables.failed ? <EmptyState icon="database" title={t('loadFailed')} /> : <RowsSkeleton />
    if (tables.value.length === 0) return <EmptyState icon="database" title={t('noTables')} />
    return (
        <View style={{ paddingTop: spacing.sm }}>
            {tables.value.map(table => (
                <TreeRow key={table.name} icon="table" title={table.name} onPress={() => router.push({ pathname: '/brain/table/[name]', params: { name: table.name } })} trailing={table.rows !== undefined ? <RowCount count={table.rows} /> : undefined} />
            ))}
        </View>
    )
}

function SearchResults({ brain, query }: { brain: Ready; query: string }) {
    const t = useTranslations('mobileBrain')
    const pages = brain.pages.filter(page => matches(page.title, query))
    const skills = brain.skills.filter(skill => matches(skill.name, query))
    const files = brain.files.filter(file => file.kind === 'file' && matches(file.path, query))
    if (pages.length + skills.length + files.length === 0) return <EmptyState icon="search" title={t('noResults')} />
    const group = (title: string, rows: ReactNode[]) =>
        rows.length > 0 && (
            <>
                <BrainSectionHeader title={title} />
                {rows}
            </>
        )
    return (
        <>
            {group(
                t('tabs.pages'),
                pages.map(page => <TreeRow key={page.slug} leading={<PageIcon type={page.type} />} title={page.title} onPress={() => openPage(page.slug)} restricted={!!page.access} />)
            )}
            {group(
                t('tabs.skills'),
                skills.map(skill => <TreeRow key={skill.slug} icon="layers" title={skill.name} onPress={() => router.push({ pathname: '/brain/skill/[slug]', params: { slug: skill.slug } })} />)
            )}
            {group(
                t('tabs.files'),
                files.map(file => <FileRow key={file.path} file={file} depth={0} />)
            )}
        </>
    )
}

// An empty Brain: Rerun fills it from the website, or a page is written by hand.
function EmptyBrain({ onSeeded }: { onSeeded: () => void }) {
    const t = useTranslations('mobileBrain')
    const caller = useCaller()
    const [site, setSite] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const fill = async () => {
        if (!caller) return
        setBusy(true)
        setError(null)
        try {
            await seedBrain(caller, site.trim() || undefined)
            onSeeded()
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : t('loadFailed'))
        } finally {
            setBusy(false)
        }
    }
    return (
        <BrainScroll>
            <EmptyState icon="brain" title={t('empty.title')} body={t('empty.body')}>
                <View style={{ alignSelf: 'stretch', gap: spacing.sm, marginTop: spacing.sm }}>
                    <TextField id="brain-website" label={t('empty.website')} value={site} onChangeText={setSite} placeholder="acme.com" verbatim />
                    {error && (
                        <AppText variant="footnote" tone="destructive" style={{ textAlign: 'center' }}>
                            {error}
                        </AppText>
                    )}
                    <PillButton label={t('empty.fill')} onPress={() => void fill()} loading={busy} />
                    <PillButton label={t('empty.write')} variant="secondary" onPress={() => router.push('/brain/new-page')} />
                </View>
            </EmptyState>
        </BrainScroll>
    )
}

function SeedingBrain() {
    const t = useTranslations('mobileBrain')
    const theme = useTheme()
    return (
        <BrainScroll>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: BRAIN.gutter, paddingTop: spacing.lg }}>
                <Icon name="globe" size={16} color={theme.mutedForeground} />
                <AppText variant="callout" tone="muted">
                    {t('seeding')}
                </AppText>
            </View>
            <BrainSectionHeader title={t('everyone')} />
            <RowsSkeleton />
        </BrainScroll>
    )
}

export function RowsSkeleton() {
    return (
        <View style={{ paddingTop: spacing.sm }}>
            {[96, 140, 112, 72, 128, 100, 84].map((width, index) => (
                <View key={index} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: BRAIN.row, paddingStart: BRAIN.gutter + 26 }}>
                    <Skeleton style={{ width: 18, height: 18, borderRadius: 5 }} />
                    <Skeleton style={{ width, height: 14 }} />
                </View>
            ))}
        </View>
    )
}

function BrainSkeleton() {
    return (
        <BrainScroll>
            <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: BRAIN.gutter }}>
                {[0, 1, 2].map(index => (
                    <Skeleton key={index} style={{ width: 124, height: 108, borderRadius: 16 }} />
                ))}
            </View>
            <RowsSkeleton />
        </BrainScroll>
    )
}

