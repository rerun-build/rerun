import { bestEffort, type Box, type CoworkerLook } from '@rerun/contracts'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { Alert, Pressable, ScrollView, View } from 'react-native'
import Animated, { FadeIn } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { createCoworker, fetchBoard, fetchBoxes } from '@/api/board'
import { listStickerIcons, shrinkStickerPicture } from '@/api/sticker-icons'
import { boxForNewCoworker, manageableBoxes, newCoworkerBlocker } from '@/auth/access'
import { useAuth, useIsWorkspaceAdmin } from '@/auth/AuthProvider'
import { AgentBuddy } from '@/components/buddy/AgentBuddy'
import { CoworkerLookChoices, hashedLook, LookActions, previewOf } from '@/components/coworker/CoworkerLookEditor'
import { SheetChrome } from '@/components/layout/SheetChrome'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { GlassButton, GLASS_BUTTON_SIZE } from '@/components/ui/GlassButton'
import { Icon } from '@/components/ui/Icon'
import { PillButton } from '@/components/ui/PillButton'
import { TextField } from '@/components/ui/TextField'
import { loadHub } from '@/data/hub-store'
import { boardKey } from '@/data/useBoard'
import * as Haptics from '@/lib/haptics'
import { useTheme } from '@/theme/theme'
import { brand, radius, spacing } from '@/theme/tokens'
import { webHost } from '@/config/environment'

const NAME_MAX = 60
const STEPS = ['name', 'look', 'box'] as const
type Step = (typeof STEPS)[number]

function BoxRow({ box, selected, onPress, divided }: { box: Box; selected: boolean; onPress: () => void; divided: boolean }) {
    const theme = useTheme()
    const t = useTranslations('mobileHome')
    const label = box.name || t('untitledBox')
    return (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48, paddingHorizontal: spacing.lg, borderTopWidth: divided ? 1 : 0, borderTopColor: theme.border, backgroundColor: pressed ? theme.muted : 'transparent' })}>
            <Icon name="square-dashed" size={16} color={theme.mutedForeground} />
            <AppText variant="body" numberOfLines={1} style={{ flex: 1 }}>
                {label}
            </AppText>
            {selected && <Icon name="check" size={16} bold color={theme.scheme === 'dark' ? brand.soft : brand.base} />}
        </Pressable>
    )
}

// A new coworker in three answers, asked by the coworker itself: its name, its look, the Box it joins
// among the ones the caller manages. Then its chat opens and it asks what it should do, as on the web.
// Nothing is created before the last button. `box` preselects a Box.
export default function NewCoworker() {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const { box: preselected } = useLocalSearchParams<{ box?: string }>()
    const { session, me } = useAuth()
    const t = useTranslations('mobileCoworker.create')
    const tAccess = useTranslations('mobileCoworker.access')
    const tCommon = useTranslations('mobileCommon')
    const [boxes, setBoxes] = useState<Box[] | null>(null)
    const [boxId, setBoxId] = useState<string | null>(preselected ?? null)
    const [name, setName] = useState('')
    // The coworker does not exist yet: its look is read from an id drawn now, and sent as it is shown.
    const [previewId] = useState(() => `new-${Math.random().toString(36).slice(2)}`)
    const [look, setLook] = useState<CoworkerLook | null>(null)
    const [drawnIcons, setDrawnIcons] = useState<ReadonlyMap<string, string>>(new Map())
    const [step, setStep] = useState<Step>('name')
    const [creating, setCreating] = useState(false)
    const [failed, setFailed] = useState(false)
    const workspaceAdmin = useIsWorkspaceAdmin()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id

    useEffect(() => {
        if (!accessToken || !workspaceId) return
        fetchBoxes({ accessToken, workspaceId })
            .then(list => {
                const manageable = manageableBoxes(list)
                setBoxes(manageable)
                setBoxId(current => boxForNewCoworker(manageable, current))
            })
            .catch(() => setFailed(true))
    }, [accessToken, workspaceId])

    const blocked = newCoworkerBlocker({ failed, manageable: boxes, admin: workspaceAdmin })
    const trimmed = name.trim()
    const worn = look ?? hashedLook(previewId)
    const caller = accessToken && workspaceId ? { accessToken, workspaceId } : null
    const unreachable = () => Promise.reject(new Error(tCommon('errors.tryAgainShortly')))
    const index = STEPS.indexOf(step)
    const last = index === STEPS.length - 1
    const canGoOn = trimmed.length > 0 && (!last || boxId !== null)

    const create = async () => {
        if (!caller || !boxId || !trimmed) return
        setCreating(true)
        try {
            const created = await createCoworker(caller, { name: trimmed, look: worn, spaceId: boxId, intro: true })
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
            // The looks of the app are read from the board: read again, the chat shows the one picked.
            bestEffort(loadHub(boardKey(caller.workspaceId), () => fetchBoard(caller), undefined, { again: true }), 'mobile.newCoworker.reloadBoard')
            router.replace({ pathname: '/chat/[id]', params: { id: created.sessionId ?? 'new', to: created.agentId } })
            if (!created.active) Alert.alert(t('pausedTitle', { name: trimmed }), t('pausedMessage'))
        } catch (err) {
            setCreating(false)
            Alert.alert(t('failed'), err instanceof Error ? err.message : tCommon('errors.tryAgainShortly'))
        }
    }

    const next = () => {
        if (!canGoOn) return
        if (last) void create()
        else setStep(STEPS[index + 1])
    }

    // A form sheet lays out its scroll view itself: wrapped in a view, it is laid out at no height.
    return (
        <>
            <ScrollView style={{ backgroundColor: theme.background }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: insets.bottom + spacing.xl, gap: spacing.xl }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <GlassButton symbol="x" label={tCommon('actions.close')} onPress={() => router.back()} />
                    <AppText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ flex: 1, textAlign: 'center' }}>
                        {t('title')}
                    </AppText>
                    <View style={{ width: GLASS_BUTTON_SIZE }} />
                </View>

                {blocked ? (
                    <AppText variant="callout" tone="muted">
                        {tAccess(blocked, { host: webHost })}
                    </AppText>
                ) : (
                    <>
                        <View style={{ alignItems: 'center', gap: spacing.md }}>
                            <AgentBuddy agentId={previewId} look={previewOf(worn, drawnIcons)} size={72} mood={trimmed ? 'idle' : 'asleep'} />
                            <Animated.View key={step} entering={FadeIn.duration(200)}>
                                <AppText variant="title" style={{ textAlign: 'center' }}>
                                    {t(`stage.${step}`)}
                                </AppText>
                            </Animated.View>
                        </View>

                        <Animated.View key={`${step}-body`} entering={FadeIn.duration(200)}>
                            {step === 'name' && <TextField id="coworker-name" label={t('nameLabel')} value={name} onChangeText={setName} placeholder={t('namePlaceholder')} maxLength={NAME_MAX} autoFocus onSubmit={next} />}
                            {step === 'look' && (
                                <View style={{ gap: spacing.lg }}>
                                    <LookActions shown={worn} draft={look} onChange={setLook} />
                                    {/* No page after page of stickers here: Next stays in reach, and the search finds the rest. */}
                                    <CoworkerLookChoices agentId={previewId} shown={worn} onChange={setLook} iconSvgs={drawnIcons} onIconDrawn={(icon, svg) => setDrawnIcons(known => new Map(known).set(icon, svg))} listIcons={(q, offset) => (caller ? listStickerIcons(caller, q, offset) : unreachable())} shrinkPicture={base64 => (caller ? shrinkStickerPicture(caller, base64) : unreachable())} more={0} />
                                </View>
                            )}
                            {step === 'box' && boxes && (
                                <View style={{ borderRadius: radius.lg, borderCurve: 'continuous', backgroundColor: theme.card, overflow: 'hidden' }}>
                                    {boxes.map((box, row) => (
                                        <BoxRow key={box.id} box={box} selected={box.id === boxId} divided={row > 0} onPress={() => setBoxId(box.id)} />
                                    ))}
                                </View>
                            )}
                        </Animated.View>

                        <View style={{ gap: spacing.sm }}>
                            <PillButton label={last ? t('chatWith', { name: trimmed }) : t('next')} onPress={next} loading={creating} disabled={!canGoOn} />
                            {index > 0 && <Button label={t('back')} symbol="chevron-left" variant="ghost" onPress={() => setStep(STEPS[index - 1])} disabled={creating} />}
                        </View>
                    </>
                )}
            </ScrollView>
            <SheetChrome />
        </>
    )
}
