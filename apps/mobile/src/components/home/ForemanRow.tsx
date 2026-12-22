import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AVATAR, HOME_GUTTER, PinSwipe, ROW_LINE, ROW_LINE_GAP, ROW_PADDING, ROW_TITLE, type PinControl } from '@/components/home/CoworkerRow'
import { StateChip, useStateLabel } from '@/components/home/StateChip'
import type { ForemanLast } from '@/components/home/useForemanLast'
import { AppText } from '@/components/ui/AppText'
import { CoworkerAvatar } from '@/components/ui/CoworkerAvatar'
import { useUnseenDone } from '@/data/InboxProvider'
import { useMachineAway } from '@/data/machine-transition'
import { foremanLabel, useForemanName } from '@/data/useForemanName'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

// The Foreman at the head of the list, drawn as a coworker's row: no time, its last conversation under its
// name, and « Done N » for the runs it finished that nobody opened yet, which « Needs you » no longer lists.
export function ForemanRow({ last, selected = false, onPress, pin }: { last: ForemanLast; selected?: boolean; onPress: () => void; pin?: PinControl }) {
    const theme = useTheme()
    const t = useTranslations('mobileHome')
    // The Chief of Staff runs on the same machine: while it is away, it sleeps like the coworkers.
    const machineAway = useMachineAway()
    const line = machineAway ? t(`machineState.tile.${machineAway}`) : last.title || t('foreman.askAnything')
    const name = foremanLabel(useForemanName())
    const unseen = useUnseenDone().get(FOREMAN_AGENT_ID) ?? 0
    const done = !machineAway && !last.running ? unseen : 0
    const doneLabel = useStateLabel('done', done)
    const row = (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={t('row.label', { name, line })} accessibilityValue={done > 0 ? { text: doneLabel } : undefined} accessibilityHint={t('row.opensConversation')} accessibilityState={{ selected }} accessibilityActions={pin ? [{ name: 'togglePin', label: pin.pinned ? t('row.unpin') : t('row.pinToTop') }] : undefined} onAccessibilityAction={event => event.nativeEvent.actionName === 'togglePin' && pin?.onToggle()} style={selected ? { backgroundColor: theme.muted } : pin ? { backgroundColor: theme.background } : undefined}>
            {({ pressed }) => (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.lg, paddingVertical: ROW_PADDING, paddingHorizontal: HOME_GUTTER, opacity: pressed ? 0.6 : 1 }}>
                    <CoworkerAvatar coworker={{ id: FOREMAN_AGENT_ID, kind: 'foreman', status: last.running ? 'working' : 'idle' }} size={AVATAR} facing="right" />
                    <View style={{ flex: 1, gap: ROW_LINE_GAP }}>
                        <AppText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.4} style={ROW_TITLE}>
                            {name}
                        </AppText>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                            {done > 0 && <StateChip state="done" count={done} agentId={FOREMAN_AGENT_ID} />}
                            <AppText variant="callout" tone="muted" numberOfLines={1} maxFontSizeMultiplier={1.4} style={[ROW_LINE, { flex: 1 }]}>
                                {line}
                            </AppText>
                        </View>
                    </View>
                </View>
            )}
        </Pressable>
    )
    return pin ? <PinSwipe pin={pin}>{row}</PinSwipe> : row
}
