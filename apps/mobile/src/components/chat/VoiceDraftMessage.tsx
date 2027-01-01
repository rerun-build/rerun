import { View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import type { KeptVoiceDraft } from '@/chat/useVoiceDrafts'
import { AppText } from '@/components/ui/AppText'
import { Badge } from '@/components/ui/Badge'
import { TextShimmer } from '@/components/ui/TextShimmer'
import * as Haptics from '@/lib/haptics'
import { FADE_IN, FADE_OUT, layoutTransition } from '@/theme/motion'
import { spacing } from '@/theme/tokens'

import { Action, UserBubble } from './Messages'
import { useVoicePlayback } from './useVoicePlayback'
import { VoiceMessageBubble } from './VoiceMessageBubble'

export type VoiceDraftActions = { send?: (id: string) => void; discard: (id: string) => void }

/** A voice message already in the conversation, pale until it has really left. */
export function VoiceDraftMessage({ draft, send, discard }: { draft: KeptVoiceDraft } & VoiceDraftActions) {
    const t = useTranslations('mobileChat.voice.draft')
    const tComposer = useTranslations('mobileChat.composer')
    const playback = useVoicePlayback({ src: draft.uri, durationMs: draft.durationMs }, 'phone')
    const sending = draft.state === 'sending'

    const footer = (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', minHeight: 36, marginRight: sending ? 0 : -spacing.sm }}>
            {sending ? (
                <Animated.View key="sending" entering={FADE_IN}>
                    <TextShimmer>
                        <AppText variant="caption" tone="muted">
                            {t('sending')}
                        </AppText>
                    </TextShimmer>
                </Animated.View>
            ) : (
                <Animated.View key="waiting" entering={FADE_IN} style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <View style={{ marginRight: spacing.xs }}>
                        <Badge label={t('ready')} tone="orange" size="xs" />
                    </View>
                    <Action
                        symbol="send"
                        label={tComposer('sendRecording')}
                        disabled={!send || draft.unsure}
                        onPress={() => {
                            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
                            send?.(draft.id)
                        }}
                    />
                    <Action symbol="x" label={tComposer('discardRecording')} onPress={() => discard(draft.id)} />
                </Animated.View>
            )}
        </View>
    )

    return (
        <Animated.View exiting={FADE_OUT} layout={layoutTransition} style={{ alignSelf: 'stretch' }}>
            <UserBubble text="" footer={footer} pale={!sending}>
                <VoiceMessageBubble voice={draft} playback={playback} />
            </UserBubble>
        </Animated.View>
    )
}
