import { View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { ChatWallpaper } from '@/components/chat/ChatWallpaper'
import { AssistantMessage, UserBubble } from '@/components/chat/Messages'
import { AppText } from '@/components/ui/AppText'
import { CoworkerAvatar } from '@/components/ui/CoworkerAvatar'
import { GlassSurface } from '@/components/ui/GlassSurface'
import { bubbleFillOf, ChatLookPreview, ChatSubject, useChatLook, useCoworkerColor, useHeaderFace, type ChatLook } from '@/lib/chat-look'
import { FADE_IN } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { spacing, withAlpha } from '@/theme/tokens'
import type { Coworker } from '@/types/coworker'

export type PreviewSubject = Pick<Coworker, 'id' | 'kind' | 'status' | 'name'>

// The phone drawn at 56 %, cut flat by the bottom of its band, like Muse's.
const PHONE = { width: 360, height: 640, scale: 0.56, band: 252, top: 24, outline: 6, radius: 56 } as const

// The header's face as the conversation draws it, without the buttons around it.
function PreviewFace({ coworker }: { coworker: PreviewSubject }) {
    const theme = useTheme()
    const face = useHeaderFace()
    const avatar = <CoworkerAvatar coworker={coworker} size={face.buddy} facing="right" animated={false} />
    return (
        <View style={{ alignItems: 'center' }}>
            {face.backdrop === 'system' ? (
                <GlassSurface colorScheme={theme.scheme} style={{ width: face.disc, height: face.disc, borderRadius: face.disc / 2, alignItems: 'center', justifyContent: 'center' }}>
                    {avatar}
                </GlassSurface>
            ) : (
                <View style={{ width: face.disc, height: face.disc, alignItems: 'center', justifyContent: 'center' }}>{avatar}</View>
            )}
            <GlassSurface colorScheme={theme.scheme} style={{ marginTop: -10, height: 38, paddingHorizontal: spacing.lg, borderRadius: 19, justifyContent: 'center' }}>
                <AppText variant="headline" numberOfLines={1} style={{ fontSize: 17 }}>
                    {coworker.name}
                </AppText>
            </GlassSurface>
        </View>
    )
}

function PreviewMessages() {
    const { answerBubbles } = useChatLook().look
    const t = useTranslations('mobileSettings.appearance')
    return (
        <View style={{ gap: spacing.md }}>
            <UserBubble text={t('previewMine1')} />
            <Animated.View key={answerBubbles ? 'bubbles' : 'page'} entering={FADE_IN}>
                <AssistantMessage text={t('previewTheirs1')} showActions={false} />
            </Animated.View>
            <UserBubble text={t('previewMine2')} />
        </View>
    )
}

type PreviewProps = { look: ChatLook; coworker: PreviewSubject }

// A small conversation drawn by the conversation's own pieces, inside a phone outlined in the bubbles' colour.
export function PhonePreview({ look, coworker }: PreviewProps) {
    const theme = useTheme()
    const fill = bubbleFillOf(look.bubble, useCoworkerColor(coworker.kind === 'foreman' ? null : coworker.id), theme.foreground)
    const shrink = (side: number) => -(side - side * PHONE.scale) / 2
    return (
        <View pointerEvents="none" style={{ height: PHONE.band, marginHorizontal: -spacing.lg, overflow: 'hidden', alignItems: 'center' }}>
            <View style={{ width: PHONE.width * PHONE.scale, height: PHONE.band - PHONE.top, marginTop: PHONE.top }}>
                <View
                    style={{
                        position: 'absolute',
                        width: PHONE.width,
                        height: PHONE.height,
                        transform: [{ translateX: shrink(PHONE.width) }, { translateY: shrink(PHONE.height) }, { scale: PHONE.scale }],
                        borderRadius: PHONE.radius,
                        borderCurve: 'continuous',
                        borderWidth: PHONE.outline,
                        borderColor: withAlpha(fill, 0.28),
                        backgroundColor: theme.background,
                        overflow: 'hidden',
                    }}
                >
                    <ChatLookPreview look={look}>
                        <ChatSubject agentId={coworker.kind === 'foreman' ? null : coworker.id}>
                            <ChatWallpaper />
                            <View style={{ paddingTop: 22, paddingHorizontal: spacing.lg, gap: spacing.xl }}>
                                <PreviewFace coworker={coworker} />
                                <PreviewMessages />
                            </View>
                        </ChatSubject>
                    </ChatLookPreview>
                </View>
            </View>
        </View>
    )
}
