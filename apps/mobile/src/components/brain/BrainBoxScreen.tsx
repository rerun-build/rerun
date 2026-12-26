import { router } from 'expo-router'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { filesInBox, pagesInBox } from '@/components/brain/brain-model'
import { BRAIN, BrainHeader, BrainScroll, Chip, EmptyState, LargeTitle, PageIcon, PropRow, TreeRow } from '@/components/brain/BrainParts'
import { FileRow, RowsSkeleton } from '@/components/brain/BrainScreen'
import { useBrain } from '@/components/brain/useBrain'
import { CoworkerAvatar } from '@/components/ui/CoworkerAvatar'
import { GlassButton } from '@/components/ui/GlassButton'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

// A Box of the Brain: the coworkers who read it, then what is filed under it.
export function BrainBoxScreen({ id }: { id: string }) {
    const t = useTranslations('mobileBrain')
    const theme = useTheme()
    const brain = useBrain()
    const overview = brain.value?.available ? brain.value : null
    const box = overview?.boxes.find(entry => entry.id === id)
    const pages = overview ? pagesInBox(overview.pages, overview.boxes, id) : []
    const files = overview ? filesInBox(overview.files, id) : []
    const readers = overview?.coworkers.filter(coworker => coworker.spaceId === id) ?? []
    return (
        <View style={{ flex: 1 }}>
            <BrainScroll>
                {!overview ? (
                    <RowsSkeleton />
                ) : (
                    <>
                        <LargeTitle title={box?.name ?? t('untitledBox')} icon="box" />
                        {readers.length > 0 && (
                            <View style={{ paddingHorizontal: BRAIN.gutter }}>
                                <PropRow icon="users" label={t('box.readBy')}>
                                    {readers.map(coworker => (
                                        <CoworkerAvatar key={coworker.id} coworker={{ id: coworker.id, kind: 'coworker', status: 'idle' }} size={24} animated={false} />
                                    ))}
                                </PropRow>
                            </View>
                        )}
                        <View style={{ height: 1, marginHorizontal: BRAIN.gutter, marginVertical: spacing.md, backgroundColor: theme.border }} />
                        {pages.map(page => (
                            <TreeRow key={page.slug} leading={<PageIcon type={page.type} />} title={page.title} onPress={() => router.push({ pathname: '/brain/page/[slug]', params: { slug: page.slug } })} restricted={!!page.access} trailing={page.tags[0] ? <Chip label={`#${page.tags[0]}`} /> : undefined} />
                        ))}
                        {files.map(file => (
                            <FileRow key={file.path} file={file} depth={0} />
                        ))}
                        {pages.length + files.length === 0 && <EmptyState icon="box" title={t('box.empty')} />}
                    </>
                )}
            </BrainScroll>
            <BrainHeader
                onBack={() => router.back()}
                trailing={<GlassButton symbol="plus" label={t('newPage')} onPress={() => router.push({ pathname: '/brain/new-page', params: { box: id } })} />}
            />
        </View>
    )
}
