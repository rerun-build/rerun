import { sectionsByBox } from '@rerun/contracts'
import { router, useLocalSearchParams } from 'expo-router'
import { ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { canManage } from '@/auth/access'
import { useCan } from '@/auth/AuthProvider'
import { generalHref } from '@/components/chat/conversation-pages'
import { detailOf, minutesSince, moodStatus, coworkerStateOf, type HomeCoworker } from '@/components/home/board'
import { CoworkerRow, HOME_GUTTER } from '@/components/home/CoworkerRow'
import { useCoworkerActivities } from '@/components/home/useCoworkerActivities'
import { usePaneInsets } from '@/components/layout/PaneSize'
import { SheetHeader } from '@/components/ui/SheetHeader'
import { AppText } from '@/components/ui/AppText'
import { CoworkerAvatar } from '@/components/ui/CoworkerAvatar'
import { Icon } from '@/components/ui/Icon'
import { PillButton } from '@/components/ui/PillButton'
import { useUnseenDone } from '@/data/InboxProvider'
import { useBoard } from '@/data/useBoard'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

const FACES = 5
const FACE = 44

// One Box, opened from the Home: who is in it, who reaches it, and a coworker added right there.
export default function BoxScreen() {
    const { id } = useLocalSearchParams<{ id: string }>()
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const topBar = usePaneInsets({ clearWindowControls: true })
    const board = useBoard()
    const createsCoworkers = useCan('coworkers.create')
    const sharesCoworkers = useCan('coworkers.share')
    const tHome = useTranslations('mobileHome')
    const unseen = useUnseenDone()
    const t = useTranslations('mobileHome.boxes')
    const tShare = useTranslations('mobileHome.boxes.share')
    const section = board.state === 'ready' ? sectionsByBox(board.coworkers, board.boxes, tHome('untitledBox'), { keepEmpty: true }).find(entry => entry.key === id) : undefined
    const activities = useCoworkerActivities(section?.members ?? [])

    const open = (coworker: HomeCoworker) => router.push(generalHref(coworker.id, coworker.generalSessionId))
    const addCoworker = () => router.push({ pathname: '/new-coworker', params: { box: id } })

    return (
        <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={{ paddingTop: insets.top + spacing.xs, paddingBottom: insets.bottom + spacing.xxl, gap: spacing.xl }}>
            <View style={{ paddingHorizontal: spacing.lg, paddingLeft: spacing.lg + topBar.left, paddingRight: spacing.lg + topBar.right }}>
                <SheetHeader title="" onBack={() => router.back()} />
            </View>

            {section && (
                <>
                    <View style={{ alignItems: 'center', gap: spacing.md, paddingHorizontal: HOME_GUTTER }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', height: FACE }}>
                            {section.members.length === 0 ? (
                                <Icon name="square-dashed" size={36} color={theme.mutedForeground} />
                            ) : (
                                section.members.slice(0, FACES).map((coworker, index) => (
                                    <View key={coworker.id} style={{ marginStart: index === 0 ? 0 : -FACE * 0.3 }}>
                                        <CoworkerAvatar coworker={{ id: coworker.id, kind: 'coworker', status: moodStatus(coworker) }} size={FACE} />
                                    </View>
                                ))
                            )}
                        </View>
                        <View style={{ alignItems: 'center', gap: spacing.xs }}>
                            <AppText variant="largeTitle" numberOfLines={2} style={{ textAlign: 'center' }}>
                                {section.label}
                            </AppText>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                                <Icon name={section.box.visibility === 'restricted' ? 'lock' : 'users'} size={13} color={theme.mutedForeground} />
                                <AppText variant="footnote" tone="muted">
                                    {t('count', { count: section.members.length })} · {section.box.visibility === 'restricted' ? t('restricted') : t('openToAll')}
                                </AppText>
                            </View>
                        </View>
                    </View>

                    <View>
                        {section.members.length === 0 ? (
                            <AppText variant="callout" tone="muted" style={{ paddingHorizontal: HOME_GUTTER, textAlign: 'center' }}>
                                {t('empty')}
                            </AppText>
                        ) : (
                            section.members.map(coworker => <CoworkerRow key={coworker.id} coworker={{ id: coworker.id, kind: 'coworker', name: coworker.name, status: moodStatus(coworker) }} state={coworkerStateOf(coworker, unseen.get(coworker.id))} count={unseen.get(coworker.id) ?? 0} line={detailOf(coworker, tHome, unseen.get(coworker.id))} activity={activities.get(coworker.id)} minutesAgo={minutesSince(coworker.latest?.updatedAt)} onPress={() => open(coworker)} />)
                        )}
                    </View>

                    {canManage(section.box.access) && (
                        <View style={{ gap: spacing.md, paddingHorizontal: HOME_GUTTER }}>
                            {createsCoworkers && <PillButton label={t('newCoworkerIn', { box: section.label })} variant={section.members.length === 0 ? 'primary' : 'secondary'} icon={<Icon name="plus" size={16} color={section.members.length === 0 ? theme.primaryForeground : theme.foreground} />} onPress={addCoworker} />}
                            {sharesCoworkers && section.members.length > 0 && <PillButton label={tShare('open')} variant="secondary" icon={<Icon name="link" size={16} color={theme.foreground} />} onPress={() => router.push({ pathname: '/box/[id]/share', params: { id } })} />}
                        </View>
                    )}
                </>
            )}
        </ScrollView>
    )
}
