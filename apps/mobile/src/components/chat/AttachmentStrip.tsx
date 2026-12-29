import { formatClock } from '@rerun/i18n/format'
import { Image } from 'expo-image'
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { FADE_IN, FADE_OUT, layoutTransition, MOTION, POP_IN } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

import { attachmentKey, isImage, type ComposerAttachment } from './attachments'

const THUMB = 76
const FILE_WIDTH = 176
const REMOVE = 24
const BADGE = 'rgba(0,0,0,0.62)'

function Media({ attachment }: { attachment: ComposerAttachment }) {
    const theme = useTheme()
    const picture = attachment.previewUri ?? (isImage(attachment) ? attachment.uri : '')
    return (
        <View style={{ width: THUMB, height: THUMB, borderRadius: radius.lg, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: theme.muted }}>
            <Image source={picture ? { uri: picture } : null} contentFit="cover" transition={MOTION.fast} accessibilityLabel={attachment.name} style={{ width: THUMB, height: THUMB }} />
            {attachment.durationSeconds !== undefined && (
                <View style={{ position: 'absolute', bottom: 5, start: 5, flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 9, backgroundColor: BADGE }}>
                    <Icon name="play-fill" size={9} color="#ffffff" />
                    <AppText variant="caption" medium maxFontSizeMultiplier={1} style={{ color: '#ffffff', fontSize: 11, lineHeight: 13, fontVariant: ['tabular-nums'] }}>
                        {formatClock(attachment.durationSeconds * 1000)}
                    </AppText>
                </View>
            )}
            {attachment.loading && (
                <Animated.View exiting={FADE_OUT} style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.4)' }}>
                    <ActivityIndicator color="#ffffff" />
                </Animated.View>
            )}
        </View>
    )
}

function Document({ attachment }: { attachment: ComposerAttachment }) {
    const theme = useTheme()
    return (
        <View accessibilityLabel={attachment.name} style={{ height: THUMB, width: FILE_WIDTH, justifyContent: 'space-between', padding: spacing.md, borderRadius: radius.lg, borderCurve: 'continuous', backgroundColor: theme.muted }}>
            {attachment.loading ? <ActivityIndicator size="small" color={theme.mutedForeground} style={{ alignSelf: 'flex-start' }} /> : <Icon name="file-text" size={20} color={theme.mutedForeground} />}
            <AppText variant="footnote" medium numberOfLines={1} ellipsizeMode="middle">
                {attachment.name}
            </AppText>
        </View>
    )
}

export function AttachmentStrip({ attachments, onRemove }: { attachments: ComposerAttachment[]; onRemove: (key: string) => void }) {
    const t = useTranslations('mobileChat.composer')
    return (
        // Never squeezed: the page of a question keeps its height while a file comes in, and would crush the strip to nothing.
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={{ gap: spacing.sm }}>
            {attachments.map(attachment => (
                <Animated.View key={attachmentKey(attachment)} entering={POP_IN} exiting={FADE_OUT} layout={layoutTransition}>
                    {isImage(attachment) || attachment.id ? <Media attachment={attachment} /> : <Document attachment={attachment} />}
                    <Pressable onPress={() => onRemove(attachmentKey(attachment))} accessibilityRole="button" accessibilityLabel={t('removeAttachment', { name: attachment.name })} hitSlop={10} style={{ position: 'absolute', top: 5, end: 5 }}>
                        <Animated.View entering={FADE_IN} style={{ width: REMOVE, height: REMOVE, borderRadius: REMOVE / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: BADGE }}>
                            <Icon name="x" size={11} bold color="#ffffff" />
                        </Animated.View>
                    </Pressable>
                </Animated.View>
            ))}
        </ScrollView>
    )
}
