import type { ConversationLink } from '@rerun/contracts'
import { calendarDaysBetween } from '@rerun/i18n/format'
import { View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { HorizontalScroll } from '@/components/chat/HorizontalScroll'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { CoworkerFace } from '@/components/ui/CoworkerFace'
import { Icon } from '@/components/ui/Icon'
import { IconTile } from '@/components/ui/IconTile'
import { useTimeFormat } from '@/lib/time'
import { FADE_IN, layoutTransition } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

const SIDE_BY_SIDE_WIDTH = 256
const FACE = 32

// The conversations a coworker or the Chief of Staff found, as on the web: a card each with the message
// that opened it and Open, side by side when there are several.
export function ConversationLinkCardView({ links, onOpen }: { links: ConversationLink[]; onOpen: (link: ConversationLink) => void }) {
    if (links.length === 1) return <ConversationLinkTile link={links[0]} onOpen={onOpen} />
    return (
        <HorizontalScroll snapToInterval={SIDE_BY_SIDE_WIDTH + spacing.sm} decelerationRate="fast">
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                {links.map(link => (
                    <View key={link.id} style={{ width: SIDE_BY_SIDE_WIDTH }}>
                        <ConversationLinkTile link={link} onOpen={onOpen} />
                    </View>
                ))}
            </View>
        </HorizontalScroll>
    )
}

function ConversationLinkTile({ link, onOpen }: { link: ConversationLink; onOpen: (link: ConversationLink) => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileCards.conversationLink')
    const { time, day } = useTimeFormat()
    const when = calendarDaysBetween(new Date(link.updatedAt), new Date()) === 0 ? time(link.updatedAt) : day(link.updatedAt)
    const preview = link.automationName ?? link.firstMessage
    return (
        <Animated.View entering={FADE_IN} layout={layoutTransition} style={{ flex: 1, gap: 10, padding: spacing.md, borderRadius: radius.lg, borderCurve: 'continuous', backgroundColor: theme.muted }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                {link.coworker ? <CoworkerFace coworker={{ id: link.coworker.agentId, kind: 'coworker', status: 'idle' }} size={FACE} /> : <IconTile symbol={link.automationName ? 'calendar-clock' : 'messages-square'} />}
                <View style={{ flex: 1, gap: 2 }}>
                    <AppText variant="callout" medium numberOfLines={1}>
                        {link.title}
                    </AppText>
                    <AppText variant="footnote" tone="muted" numberOfLines={1}>
                        {link.coworker ? t('withCoworker', { name: link.coworker.name, when }) : when}
                    </AppText>
                </View>
                {link.archived ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <Icon name="archive" size={12} color={theme.mutedForeground} />
                        <AppText variant="caption" tone="muted">
                            {t('archived')}
                        </AppText>
                    </View>
                ) : null}
            </View>
            {preview ? (
                <View style={{ borderStartWidth: 2, borderColor: theme.border, paddingStart: 10 }}>
                    <AppText variant="footnote" tone="muted" numberOfLines={2}>
                        {preview}
                    </AppText>
                </View>
            ) : null}
            <View style={{ marginTop: 'auto', alignSelf: 'flex-start' }}>
                <Button size="sm" variant="outline" label={t('open')} onPress={() => onOpen(link)} />
            </View>
        </Animated.View>
    )
}
