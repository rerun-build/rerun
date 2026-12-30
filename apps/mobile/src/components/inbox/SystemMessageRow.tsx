import { SYSTEM_SENDER_NAME, systemActionOf } from '@rerun/contracts'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AVATAR } from '@/components/home/CoworkerRow'
import { minutesSince } from '@/components/home/board'
import type { SystemRowItem } from '@/components/inbox/inbox'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { ProviderLogo } from '@/components/ui/ProviderLogo'
import { SwipeAction } from '@/components/ui/SwipeAction'
import { useWhatsNew } from '@/data/useWhatsNew'
import { useTimeAgo } from '@/lib/time'
import { useTheme } from '@/theme/theme'
import { brand, spacing } from '@/theme/tokens'

type SystemMessageRowProps = {
    item: SystemRowItem
    /** Opens the screen the message is about, and closes it. */
    onAct: (item: SystemRowItem) => void
    onMarkRead: (item: SystemRowItem) => void
}

// A message of the team behind the app, as on the web: its mark, its title and two lines of its text, with
// the button that opens the right screen. A tap unfolds the whole text in place, which does not close it.
export function SystemMessageRow({ item, onAct, onMarkRead }: SystemMessageRowProps) {
    const theme = useTheme()
    const timeAgo = useTimeAgo()
    const t = useTranslations('mobileHome.inbox')
    const [unfolded, setUnfolded] = useState(false)
    const minutes = minutesSince(item.updatedAt)
    const { title, message, action } = item.systemMessage
    const hasNews = useWhatsNew().entries.length > 0
    const known = systemActionOf(action)
    const button = known?.destination === 'whats_new' && !hasNews ? null : known

    return (
        <SwipeAction label={t('row.read')} icon="circle-check" color={brand.base} onAction={() => onMarkRead(item)}>
            <View style={{ backgroundColor: theme.background, paddingBottom: spacing.md }}>
                <Pressable
                    onPress={() => setUnfolded(current => !current)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: unfolded }}
                    accessibilityLabel={t('row.label', { headline: `${SYSTEM_SENDER_NAME}, ${title}`, detail: message })}
                    accessibilityActions={[{ name: 'markRead', label: t('row.markRead') }]}
                    onAccessibilityAction={event => event.nativeEvent.actionName === 'markRead' && onMarkRead(item)}
                    style={({ pressed }) => ({ backgroundColor: pressed ? theme.muted : undefined })}>
                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.lg, paddingTop: spacing.md, paddingHorizontal: spacing.xl }}>
                        <View style={{ paddingTop: 2 }}>
                            <ProviderLogo provider="rerun" size={AVATAR} />
                        </View>
                        <View style={{ flex: 1, gap: 2 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm }}>
                                <AppText variant="footnote" tone="muted" maxFontSizeMultiplier={1.4} style={{ flex: 1 }}>
                                    {SYSTEM_SENDER_NAME}
                                </AppText>
                                {minutes !== null && (
                                    <AppText variant="footnote" tone="muted" maxFontSizeMultiplier={1.4}>
                                        {timeAgo(minutes)}
                                    </AppText>
                                )}
                            </View>
                            <AppText variant="callout" medium numberOfLines={unfolded ? undefined : 2} maxFontSizeMultiplier={1.4}>
                                {title}
                            </AppText>
                            <AppText variant="footnote" tone="muted" numberOfLines={unfolded ? undefined : 2} maxFontSizeMultiplier={1.4}>
                                {message}
                            </AppText>
                        </View>
                    </View>
                </Pressable>
                {(button || unfolded) && (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingTop: spacing.sm, paddingStart: spacing.xl + AVATAR + spacing.lg, paddingEnd: spacing.xl }}>
                        {button && <Button size="sm" variant={unfolded ? 'default' : 'outline'} label={button.label} onPress={() => onAct(item)} />}
                        {unfolded && <Button size="sm" variant={button ? 'ghost' : 'default'} label={t('system.dismiss')} onPress={() => onMarkRead(item)} />}
                    </View>
                )}
            </View>
        </SwipeAction>
    )
}
