import type { TriggeringMessage } from '@rerun/contracts'
import { formatContact } from '@rerun/i18n/format'
import { View } from 'react-native'
import { useLocale, useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

import { BUBBLE_GAP, BUBBLE_PADDING_X, BUBBLE_PADDING_Y, BUBBLE_RADIUS } from '../Messages'
import { ThreadDivider } from './ThreadDivider'

// Someone wrote on the linked Mac, not the user in this chat: where it came from, then the message
// itself, on the side of who is not the reader. The web's `MessagesRunBlock`.
export function MessagesRunBlock({ message }: { message: TriggeringMessage }) {
    const t = useTranslations('mobileChat.origins')
    const locale = useLocale()
    const theme = useTheme()
    const { conversation, attachments, text } = message
    const sender = message.from.name ?? message.from.handle
    const bubble = { maxWidth: '80%', alignSelf: 'flex-start', paddingHorizontal: BUBBLE_PADDING_X, paddingVertical: BUBBLE_PADDING_Y, borderRadius: BUBBLE_RADIUS, borderCurve: 'continuous', backgroundColor: theme.muted } as const
    return (
        <View style={{ gap: spacing.md }}>
            <ThreadDivider
                symbol="message-circle"
                pieces={[
                    { kind: 'text', text: t('messageReceived') },
                    { kind: 'name', text: formatContact(conversation.name || sender, locale) },
                ]}
            />
            <View style={{ gap: BUBBLE_GAP }}>
                {conversation.group && (
                    <AppText variant="caption" tone="muted" numberOfLines={1} style={{ paddingHorizontal: BUBBLE_PADDING_X }}>
                        {formatContact(sender, locale)}
                    </AppText>
                )}
                {text ? (
                    <View style={bubble}>
                        <AppText variant="body" selectable>
                            {text}
                        </AppText>
                    </View>
                ) : null}
                {attachments.length > 0 && (
                    <View style={{ ...bubble, flexDirection: 'row', alignItems: 'center', gap: BUBBLE_GAP }}>
                        <Icon name="paperclip" size={14} color={theme.mutedForeground} />
                        <AppText variant="callout" tone="muted">
                            {t('messageAttachments', { count: attachments.length })}
                        </AppText>
                    </View>
                )}
            </View>
        </View>
    )
}
