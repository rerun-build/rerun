import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { fetchBrainPublished, fetchSharedTable } from '@/api/brain'
import { openPublishedPage } from '@/api/published'
import { BrainHeader, BrainScroll, EmptyState, LargeTitle, TreeRow } from '@/components/brain/BrainParts'
import { RowsSkeleton } from '@/components/brain/BrainScreen'
import { SharedFolder, useImportFiles } from '@/components/brain/SharedFolder'
import { useCaller } from '@/auth/useCaller'
import { useBrainRead } from '@/components/brain/useBrain'
import { AttachSheetScope } from '@/components/chat/attach/AttachPanel'
import { AppText } from '@/components/ui/AppText'
import { GlassButton } from '@/components/ui/GlassButton'
import { Card, Separator } from '@/components/ui/GroupedList'
import { PillButton } from '@/components/ui/PillButton'
import { openInAppBrowser } from '@/lib/in-app-browser'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

// One folder of the shared folder, reached from a Box or a search; + imports files into it.
export function FolderScreen({ path }: { path: string }) {
    return (
        <AttachSheetScope>
            <Folder path={path} />
        </AttachSheetScope>
    )
}

function Folder({ path }: { path: string }) {
    const t = useTranslations('mobileBrain')
    const importFiles = useImportFiles(path)
    const name = path.split('/').filter(Boolean).pop() ?? t('tabs.files')
    return (
        <View style={{ flex: 1 }}>
            <BrainScroll>
                <LargeTitle title={name} icon="folder" />
                <SharedFolder path={path} depth={0} />
            </BrainScroll>
            <BrainHeader onBack={() => router.back()} trailing={<GlassButton symbol="upload" label={t('importFiles')} disabled={importFiles.busy} onPress={importFiles.open} />} />
        </View>
    )
}

const cellText = (value: unknown) => (value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value))

// A table of the shared database, fifty rows at a time; a row opens with every field.
export function TableScreen({ name }: { name: string }) {
    const t = useTranslations('mobileBrain.table')
    const theme = useTheme()
    const [offset, setOffset] = useState(0)
    const [open, setOpen] = useState<number | null>(null)
    const rows = useBrainRead(`table:${name}:${offset}`, caller => fetchSharedTable(caller, name, offset))
    const page = rows.value
    const shown = page?.columns.slice(0, 3) ?? []
    return (
        <View style={{ flex: 1 }}>
            <BrainScroll>
                <LargeTitle title={name} icon="table" />
                {!page && <RowsSkeleton />}
                {page?.rows.length === 0 && <EmptyState icon="table" title={t('empty')} />}
                {page && page.rows.length > 0 && (
                    <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
                        <Card>
                            {page.rows.map((row, index) => (
                                <View key={index}>
                                    {index > 0 && <Separator />}
                                    <Pressable onPress={() => setOpen(open === index ? null : index)} accessibilityRole="button" style={({ pressed }) => ({ paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: 2, backgroundColor: pressed ? theme.muted : 'transparent' })}>
                                        {(open === index ? page.columns : shown).map(column => (
                                            <View key={column} style={{ flexDirection: 'row', gap: spacing.sm }}>
                                                <AppText variant="footnote" tone="muted" numberOfLines={1} style={{ width: 96 }}>
                                                    {column}
                                                </AppText>
                                                <AppText variant="footnote" numberOfLines={open === index ? undefined : 1} style={{ flex: 1 }}>
                                                    {cellText(row[column])}
                                                </AppText>
                                            </View>
                                        ))}
                                    </Pressable>
                                </View>
                            ))}
                        </Card>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                            <AppText variant="footnote" tone="muted">
                                {t('range', { from: offset + 1, to: offset + page.rows.length, total: page.total })}
                            </AppText>
                            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                                {offset > 0 && <PillButton label={t('previous')} variant="secondary" onPress={() => setOffset(Math.max(0, offset - 50))} />}
                                {offset + page.rows.length < page.total && <PillButton label={t('next')} variant="secondary" onPress={() => setOffset(offset + 50)} />}
                            </View>
                        </View>
                    </View>
                )}
            </BrainScroll>
            <BrainHeader onBack={() => router.back()} />
        </View>
    )
}

// What the workspace's coworkers published: a tap opens the page, signed in.
export function PublishedScreen() {
    const t = useTranslations('mobileBrain')
    const caller = useCaller()
    const links = useBrainRead('published', fetchBrainPublished)
    const open = async (slug: string, url: string) => {
        const signed = caller ? await openPublishedPage(caller, slug).catch(() => null) : null
        openInAppBrowser({ url: signed ?? url })
    }
    return (
        <View style={{ flex: 1 }}>
            <BrainScroll>
                <LargeTitle title={t('published')} icon="globe" />
                {!links.value && <RowsSkeleton />}
                {links.value?.length === 0 && <EmptyState icon="globe" title={t('publishedEmpty')} />}
                <View style={{ paddingTop: spacing.sm }}>
                    {links.value?.map(link => (
                        <TreeRow key={link.slug} icon={link.kind === 'site' ? 'globe' : 'file'} title={link.title || link.slug} onPress={() => void open(link.slug, link.url)} />
                    ))}
                </View>
            </BrainScroll>
            <BrainHeader onBack={() => router.back()} />
        </View>
    )
}
