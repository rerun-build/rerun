import { agentKindOfEngineId } from '@rerun/contracts'
import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'

import { AppText } from '@/components/ui/AppText'
import { CoworkerFace } from '@/components/ui/CoworkerFace'
import { GROUPED_ROW_HEIGHT } from '@/components/ui/GroupedList'
import { spacing } from '@/theme/tokens'

import type { AddOnMember } from './add-ons'

const FACE = 32
export const FACE_INSET = spacing.lg + FACE + spacing.md

export function AddOnCoworkerRow({ coworker, detail, onOpen, children }: { coworker: AddOnMember; detail: string | null; onOpen?: () => void; children?: ReactNode }) {
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: GROUPED_ROW_HEIGHT + 4, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
            <Pressable onPress={onOpen} disabled={!onOpen} accessibilityRole={onOpen ? 'button' : undefined} accessibilityLabel={onOpen ? coworker.name : undefined} style={({ pressed }) => ({ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.md, opacity: pressed ? 0.6 : 1 })}>
                <CoworkerFace coworker={{ id: coworker.id, kind: agentKindOfEngineId(coworker.id), status: 'idle' }} size={FACE} animated={false} />
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <AppText variant="body" numberOfLines={1}>
                        {coworker.name}
                    </AppText>
                    {detail ? (
                        <AppText variant="footnote" tone="muted" numberOfLines={1} ellipsizeMode="middle">
                            {detail}
                        </AppText>
                    ) : null}
                </View>
            </Pressable>
            {children}
        </View>
    )
}
