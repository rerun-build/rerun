import { AGENT_SHARE_MAX_COWORKERS, callsLeftBehind, sectionsByBox, teamSharePlan, withPicked } from '@rerun/contracts'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Alert, Pressable, ScrollView, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { createTeamCopyLink } from '@/api/coworker-copy'
import { canManage } from '@/auth/access'
import { useCaller } from '@/auth/useCaller'
import { moodStatus, type HomeCoworker } from '@/components/home/board'
import { CopyPanel } from '@/components/share/CoworkerCopy'
import { useTeamCopyPlans } from '@/components/share/useTeamCopyPlans'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { CoworkerAvatar } from '@/components/ui/CoworkerAvatar'
import { Rows, Section, SectionTitle } from '@/components/ui/GroupedList'
import { Icon } from '@/components/ui/Icon'
import { SheetHeader } from '@/components/ui/SheetHeader'
import { useBoard } from '@/data/useBoard'
import { useSystemBack } from '@/lib/system-back'
import { FADE_IN, RISE_IN_BLOCK, SINK_OUT_BLOCK } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

type Step = 'pick' | 'send'

// Several coworkers under one link, opened from a Box: who goes, then what of theirs goes with them. The
// web's dialog shows both side by side.
export default function BoxShareSheet() {
    const { id } = useLocalSearchParams<{ id: string }>()
    const t = useTranslations('mobileHome.boxes.share')
    const tHome = useTranslations('mobileHome')
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const caller = useCaller()
    const board = useBoard()
    const [step, setStep] = useState<Step>('pick')
    const [changed, setChanged] = useState<ReadonlySet<string> | null>(null)
    useSystemBack(step === 'send', () => setStep('pick'))

    const sections = board.state === 'ready' ? sectionsByBox(board.coworkers, board.boxes.filter(box => canManage(box.access)), tHome('untitledBox')) : []
    const ordered = [...sections.filter(section => section.key === id), ...sections.filter(section => section.key !== id)]
    const coworkers = ordered.flatMap(section => section.members)
    // The whole Box goes until the person changes it.
    const ids = changed ?? new Set(coworkers.filter(coworker => coworker.spaceId === id).slice(0, AGENT_SHARE_MAX_COWORKERS).map(coworker => coworker.id))
    const picked = coworkers.filter(coworker => ids.has(coworker.id))
    const full = picked.length >= AGENT_SHARE_MAX_COWORKERS
    const { plans, ready, failed, retry } = useTeamCopyPlans(
        caller,
        picked.map(coworker => coworker.id),
        () => {
            Alert.alert(t('refused'))
            router.back()
        },
    )
    const plan = ready ? teamSharePlan(picked.flatMap(coworker => plans.get(coworker.id) ?? [])) : null
    const [missing] = callsLeftBehind(picked, plans, coworkers)

    const pick = (members: string[], on: boolean) => setChanged(withPicked(ids, members, on))

    // Kept as a view of its own, as the coworker's share sheet: flattened, the list would be laid over the header.
    return (
        <View collapsable={false} style={{ flex: 1, backgroundColor: theme.background }}>
            <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: spacing.sm }}>
                {step === 'pick' ? <SheetHeader title={full ? t('full', { max: AGENT_SHARE_MAX_COWORKERS }) : t('title')} onClose={() => router.back()} /> : <SheetHeader title={t('count', { count: picked.length })} onBack={() => setStep('pick')} />}
            </View>
            {step === 'send' && caller ? (
                <Animated.View entering={FADE_IN} style={{ flex: 1 }}>
                    <CopyPanel
                        plan={plan}
                        failed={failed}
                        onRetry={retry}
                        names={picked.map(coworker => coworker.name)}
                        bottomInset={insets.bottom}
                        createLink={include => createTeamCopyLink(caller, { agentIds: picked.map(coworker => coworker.id), include })}
                    />
                </Animated.View>
            ) : (
                <Animated.View entering={FADE_IN} style={{ flex: 1 }}>
                    <ScrollView contentContainerStyle={{ gap: spacing.xl, padding: spacing.lg }}>
                        {ordered.map(section => {
                            const members = section.members.map(member => member.id)
                            const all = members.every(member => ids.has(member))
                            return (
                                <View key={section.key} style={{ gap: spacing.sm }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                        <SectionTitle>{section.label}</SectionTitle>
                                        {members.length > 1 && (
                                            <Pressable onPress={() => pick(members, !all)} hitSlop={12} accessibilityRole="button" accessibilityLabel={`${all ? t('none') : t('all')}, ${section.label}`} style={({ pressed }) => ({ paddingHorizontal: spacing.lg, opacity: pressed ? 0.6 : 1 })}>
                                                <AppText variant="footnote" medium>
                                                    {all ? t('none') : t('all')}
                                                </AppText>
                                            </Pressable>
                                        )}
                                    </View>
                                    <Section>
                                        <Rows>
                                            {section.members.map(coworker => (
                                                <PickRow key={coworker.id} coworker={coworker} checked={ids.has(coworker.id)} disabled={full && !ids.has(coworker.id)} onPress={() => pick([coworker.id], !ids.has(coworker.id))} />
                                            ))}
                                        </Rows>
                                    </Section>
                                </View>
                            )
                        })}
                    </ScrollView>
                    <View style={{ gap: spacing.md, paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: insets.bottom + spacing.md }}>
                        {missing && (
                            <Animated.View key={`${missing.from.id}:${missing.to.id}`} entering={RISE_IN_BLOCK} exiting={SINK_OUT_BLOCK} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                                <CoworkerAvatar coworker={{ id: missing.to.id, kind: 'coworker', status: moodStatus(missing.to) }} size={28} />
                                <AppText variant="footnote" tone="muted" style={{ flex: 1 }}>
                                    {t('leftBehind', { from: missing.from.name, to: missing.to.name })}
                                </AppText>
                                <Button label={t('add')} variant="outline" size="sm" symbol="plus" disabled={full} onPress={() => pick([missing.to.id], true)} />
                            </Animated.View>
                        )}
                        <Button label={t('continue', { count: picked.length })} disabled={picked.length === 0} onPress={() => setStep('send')} />
                    </View>
                </Animated.View>
            )}
        </View>
    )
}

function PickRow({ coworker, checked, disabled, onPress }: { coworker: HomeCoworker; checked: boolean; disabled: boolean; onPress: () => void }) {
    const theme = useTheme()
    return (
        <Pressable
            onPress={onPress}
            disabled={disabled}
            accessibilityRole="checkbox"
            accessibilityLabel={coworker.name}
            accessibilityState={{ checked, disabled }}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 60, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: pressed ? theme.muted : 'transparent', opacity: disabled ? 0.45 : 1 })}
        >
            <CoworkerAvatar coworker={{ id: coworker.id, kind: 'coworker', status: moodStatus(coworker) }} size={36} />
            <View style={{ flex: 1, minWidth: 0 }}>
                <AppText variant="body" tone={checked ? 'default' : 'muted'} numberOfLines={1}>
                    {coworker.name}
                </AppText>
                {coworker.description ? (
                    <AppText variant="footnote" tone="muted" numberOfLines={1}>
                        {coworker.description}
                    </AppText>
                ) : null}
            </View>
            <Icon name={checked ? 'square-check-fill' : 'square'} size={20} color={checked ? theme.foreground : theme.mutedForeground} />
        </Pressable>
    )
}
