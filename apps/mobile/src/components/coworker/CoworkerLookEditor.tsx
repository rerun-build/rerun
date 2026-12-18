import { rolledCoworkerLook, type CoworkerLook, type CoworkerSticker, type StickerIconPage } from '@rerun/contracts'
import { useState } from 'react'
import { Modal, Platform, Pressable, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import Animated, { FadeIn } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { AgentBuddy } from '@/components/buddy/AgentBuddy'
import { buddyColor, buddyEyes, buddyMouth, type BuddyLook, type BuddyMood } from '@/components/buddy/look'
import { CoworkerStickerChoices } from '@/components/coworker/CoworkerStickerChoices'
import { ChoicesTitle, SkeletonCells } from '@/components/coworker/look-cells'
import { EyesChoices, MaterialRow, MouthChoices, QuickColorRow, type LookChoicesProps } from '@/components/coworker/look-choices'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { GlassButton } from '@/components/ui/GlassButton'
import { Icon } from '@/components/ui/Icon'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import * as Haptics from '@/lib/haptics'
import { layoutTransition, MOTION } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

// How close to the end of the sheet its next page of stickers is asked.
const NEAR_END = 400
const STAGE = 120
const STAGE_TYPING = 76
const DIE = 40

// The look a coworker nobody dressed wears, hashed from its id as on the board.
export function hashedLook(agentId: string): CoworkerLook {
    return { eyes: buddyEyes(agentId, {}), mouth: buddyMouth(agentId, {}), color: buddyColor(agentId) }
}

// What the preview draws: an icon sticker comes as the SVG the hub drew it into, or not at all.
export function previewOf({ eyes, mouth, color, material, sticker }: CoworkerLook, iconSvgs: ReadonlyMap<string, string>): BuddyLook {
    const base: BuddyLook = { eyes, mouth, color, material }
    if (!sticker) return base
    if (sticker.kind !== 'icon') return { ...base, sticker }
    const svg = iconSvgs.get(sticker.icon)
    return svg ? { ...base, sticker: { kind: 'icon', svg } } : base
}

// The sticker pages ask for their next page as the sheet holding them nears its end.
function useStickerPaging() {
    const [more, setMore] = useState(0)
    const onScroll = ({ nativeEvent: { layoutMeasurement, contentOffset, contentSize } }: NativeSyntheticEvent<NativeScrollEvent>) => {
        if (layoutMeasurement.height + contentOffset.y >= contentSize.height - NEAR_END) setMore(count => count + 1)
    }
    return { more, onScroll, scrollEventThrottle: 250 }
}

type StickerSource = {
    iconSvgs: ReadonlyMap<string, string>
    onIconDrawn: (icon: string, svg: string) => void
    listIcons: (q: string, offset: number) => Promise<StickerIconPage>
    shrinkPicture: (base64: string) => Promise<CoworkerSticker>
}

type FaceTab = 'face' | 'sticker'

// "Face and sticker": a sheet over the page, the buddy small at its top, the face or the sticker.
function FaceAndStickerSheet({ open, onClose, agentId, shown, change, disabled, iconSvgs, onIconDrawn, listIcons, shrinkPicture }: StickerSource & { open: boolean; onClose: () => void; agentId: string; shown: CoworkerLook; change: (look: CoworkerLook) => void; disabled?: boolean }) {
    const t = useTranslations('mobileCoworker.look')
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const [tab, setTab] = useState<FaceTab>('face')
    const paging = useStickerPaging()
    const choices: LookChoicesProps = { agentId, look: shown, choose: patch => change({ ...shown, ...patch }), disabled }
    const pickSticker = (sticker: CoworkerSticker | null, svg?: string) => {
        if (sticker?.kind === 'icon' && svg) onIconDrawn(sticker.icon, svg)
        const { sticker: _worn, ...rest } = shown
        change({ ...rest, ...(sticker && { sticker }) })
    }
    return (
        <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
            <View style={{ flex: 1, backgroundColor: theme.background }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingTop: spacing.lg + (Platform.OS === 'android' ? insets.top : 0), paddingBottom: spacing.md }}>
                    <AgentBuddy agentId={agentId} look={previewOf(shown, iconSvgs)} size={44} />
                    <View style={{ flex: 1 }}>
                        <SegmentedControl<FaceTab>
                            options={[
                                { value: 'face', label: t('face') },
                                { value: 'sticker', label: t('sticker') },
                            ]}
                            value={tab}
                            onChange={setTab}
                        />
                    </View>
                    <Button label={t('done')} size="sm" variant="ghost" onPress={onClose} />
                </View>
                <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" onScroll={paging.onScroll} scrollEventThrottle={paging.scrollEventThrottle} contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: insets.bottom + spacing.xl, gap: spacing.lg }}>
                    {tab === 'face' ? (
                        <>
                            <View style={{ gap: spacing.sm }}>
                                <ChoicesTitle>{t('eyes')}</ChoicesTitle>
                                <EyesChoices {...choices} />
                            </View>
                            <View style={{ gap: spacing.sm }}>
                                <ChoicesTitle>{t('mouth')}</ChoicesTitle>
                                <MouthChoices {...choices} />
                            </View>
                        </>
                    ) : (
                        <CoworkerStickerChoices sticker={shown.sticker} iconSvgs={iconSvgs} onPick={pickSticker} listIcons={listIcons} shrinkPicture={shrinkPicture} more={paging.more} disabled={disabled} />
                    )}
                </ScrollView>
            </View>
        </Modal>
    )
}

type CoworkerLookFieldsProps = StickerSource & {
    agentId: string
    // The look shown, the draft or the hashed one; undefined while the saved one is read.
    shown: CoworkerLook | undefined
    onChange: (look: CoworkerLook) => void
    // The keyboard is up: the buddy shrinks and the die steps aside.
    compact?: boolean
    mood?: BuddyMood
    disabled?: boolean
}

// The buddy in large with its die, seven colours and the colour well, the nine materials, and the face
// and sticker behind one link: the new coworker page and the Appearance sheet (RER-1297).
export function CoworkerLookFields({ agentId, shown, onChange, compact, mood, disabled, ...stickers }: CoworkerLookFieldsProps) {
    const t = useTranslations('mobileCoworker.look')
    const theme = useTheme()
    const [rolls, setRolls] = useState(0)
    const [faceOpen, setFaceOpen] = useState(false)
    const change = (next: CoworkerLook) => {
        Haptics.selectionAsync()
        onChange(next)
    }
    const roll = () => {
        if (!shown) return
        setRolls(count => count + 1)
        change(rolledCoworkerLook(shown))
    }
    const size = compact ? STAGE_TYPING : STAGE
    return (
        <View style={{ gap: spacing.lg }}>
            <Animated.View layout={layoutTransition} style={{ alignSelf: 'center', width: size, height: size }}>
                <Animated.View key={rolls} entering={rolls ? FadeIn.duration(MOTION.base) : undefined}>
                    <AgentBuddy agentId={agentId} look={shown ? previewOf(shown, stickers.iconSvgs) : undefined} size={size} mood={mood} />
                </Animated.View>
                {!compact && (
                    <View style={{ position: 'absolute', top: size * 0.62, end: -(DIE + spacing.sm) }}>
                        <GlassButton symbol="dices" label={t('roll')} size={DIE} onPress={roll} disabled={disabled || !shown} />
                    </View>
                )}
            </Animated.View>
            {shown ? (
                <>
                    <QuickColorRow agentId={agentId} look={shown} choose={patch => change({ ...shown, ...patch })} disabled={disabled} />
                    <MaterialRow agentId={agentId} look={shown} choose={patch => change({ ...shown, ...patch })} disabled={disabled} />
                    <Pressable accessibilityRole="button" disabled={disabled} onPress={() => setFaceOpen(true)} style={({ pressed }) => ({ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 36, paddingHorizontal: spacing.md, opacity: pressed ? 0.6 : 1 })}>
                        <AppText variant="footnote" medium>
                            {t('faceAndSticker')}
                        </AppText>
                        <Icon name="chevron-right" size={13} color={theme.mutedForeground} />
                    </Pressable>
                    <FaceAndStickerSheet open={faceOpen} onClose={() => setFaceOpen(false)} agentId={agentId} shown={shown} change={change} disabled={disabled} {...stickers} />
                </>
            ) : (
                <SkeletonCells columns={7} count={14} />
            )}
        </View>
    )
}

type CoworkerLookEditorProps = {
    agentId: string
    // The look it wears now, null while it keeps the one hashed from its id, undefined while it is read:
    // the preview keeps the look the board gives it meanwhile.
    look: CoworkerLook | null | undefined
    // The SVG of the icon sticker it wears, when it wears one.
    iconSvg: string | null
    listIcons: (q: string, offset: number) => Promise<StickerIconPage>
    shrinkPicture: (base64: string) => Promise<CoworkerSticker>
    saving: boolean
    disabled?: boolean
    onCancel: () => void
    onSave: (look: CoworkerLook | null) => void
}

// A coworker's buddy, dressed with the fields of New coworker. Nothing is saved until Save: the buddy
// above shows the look tried on.
export function CoworkerLookEditor({ agentId, look, iconSvg, listIcons, shrinkPicture, saving, disabled, onCancel, onSave }: CoworkerLookEditorProps) {
    const t = useTranslations('mobileCoworker.look')
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const reading = look === undefined
    const [draft, setDraft] = useState<CoworkerLook | null>(look ?? null)
    const [drawnIcons, setDrawnIcons] = useState<ReadonlyMap<string, string>>(new Map())
    // The icon it wears may be drawn after the sheet opened.
    const iconSvgs: ReadonlyMap<string, string> = look?.sticker?.kind === 'icon' && iconSvg ? new Map(drawnIcons).set(look.sticker.icon, iconSvg) : drawnIcons
    const shown = reading ? undefined : (draft ?? hashedLook(agentId))
    const changed = JSON.stringify(draft) !== JSON.stringify(look ?? null)

    // Like every sheet of the app, one scroll view from the top, the header inside it.
    return (
        <ScrollView style={{ backgroundColor: theme.background }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: insets.bottom + spacing.xl, gap: spacing.lg }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <View style={{ flex: 1, alignItems: 'flex-start' }}>
                    <GlassButton symbol="x" label={t('cancel')} onPress={onCancel} />
                </View>
                <AppText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ flexShrink: 1, textAlign: 'center' }}>
                    {t('title')}
                </AppText>
                <View style={{ flex: 1, alignItems: 'flex-end' }}>
                    <Button label={t('save')} size="sm" onPress={() => onSave(draft)} loading={saving} disabled={!changed || disabled} />
                </View>
            </View>
            <CoworkerLookFields agentId={agentId} shown={shown} onChange={setDraft} iconSvgs={iconSvgs} onIconDrawn={(icon, svg) => setDrawnIcons(known => new Map(known).set(icon, svg))} listIcons={listIcons} shrinkPicture={shrinkPicture} disabled={disabled || saving} />
        </ScrollView>
    )
}
