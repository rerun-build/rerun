import { COWORKER_EYES, COWORKER_MATERIALS, COWORKER_MOUTHS, COWORKER_PALETTE, COWORKER_STATE_COLOR, COWORKER_SWATCH_NAMES, coworkerStateTooClose, type CoworkerLook, type CoworkerSticker, type StickerIconPage } from '@rerun/contracts'
import { useId, useState } from 'react'
import { Pressable, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg from 'react-native-svg'
import { useTranslations } from 'use-intl'

import { AgentBuddy } from '@/components/buddy/AgentBuddy'
import { BUDDY_FACE_CENTER, BuddyFace } from '@/components/buddy/BuddyFace'
import { BUDDY_GEOMETRY } from '@/components/buddy/geometry'
import { buddyColor, buddyEyes, buddyMouth, shade, type BuddyLook } from '@/components/buddy/look'
import { CoworkerStickerChoices } from '@/components/coworker/CoworkerStickerChoices'
import { Cell, Cells, ChoicesTitle, SkeletonCells } from '@/components/coworker/look-cells'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { ColorWell } from '@/components/ui/ColorWell'
import { GlassButton } from '@/components/ui/GlassButton'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import * as Haptics from '@/lib/haptics'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

const SWATCHES = Object.entries(COWORKER_SWATCH_NAMES)
const PALETTE = new Set<string>(COWORKER_PALETTE)

// How close to the end of the sheet its next page of stickers is asked.
const NEAR_END = 400

const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]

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

const FACE_SIDE = 22

// The face alone, cut out of the buddy's wall, under a band of the colour its top wears.
function FaceSwatch({ look, size }: { look: CoworkerLook; size: number }) {
    const theme = useTheme()
    const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
    const depth = BUDDY_GEOMETRY.depth
    return (
        <View style={{ width: size, height: size, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: theme.buddyBody }}>
            <View style={{ height: size * 0.18, backgroundColor: look.color }} />
            <Svg width={size} height={size * 0.82} viewBox={`${BUDDY_FACE_CENTER - FACE_SIDE / 2} ${depth / 2 - FACE_SIDE / 2} ${FACE_SIDE} ${FACE_SIDE}`}>
                <BuddyFace uid={uid} eyes={look.eyes} mouth={look.mouth} mood="idle" depth={depth} light={shade(look.color, 0.35)} lit tint={look.color} />
            </Svg>
        </View>
    )
}

function Swatch({ color, selected, label, size, onPress, disabled }: { color: string; selected: boolean; label: string; size: number; onPress: () => void; disabled?: boolean }) {
    const theme = useTheme()
    return (
        <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress} style={{ width: size + 8, height: size + 8, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, borderWidth: 2, borderColor: selected ? theme.foreground : 'transparent' }}>
            <View style={{ width: size, height: size, borderRadius: radius.pill, backgroundColor: color }} />
        </Pressable>
    )
}

type ChoicesProps = { agentId: string; look: CoworkerLook; choose: (patch: Partial<CoworkerLook>) => void; disabled?: boolean }

function ColorChoices({ look, choose, disabled }: ChoicesProps) {
    const t = useTranslations('mobileCoworker.look')
    const custom = !PALETTE.has(look.color)
    const tooClose = coworkerStateTooClose(look.color)
    const swatches = SWATCHES.map(([color, colorName]) => <Swatch key={color} color={color} selected={look.color === color} label={t(`colors.${colorName}`)} size={34} disabled={disabled} onPress={() => choose({ color })} />)
    const well = (
        <View key="custom" style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center' }}>
            <ColorWell value={custom ? look.color : '#ffffff'} onChange={color => choose({ color })} />
        </View>
    )
    return (
        <View style={{ gap: spacing.sm }}>
            <Cells
                items={[...swatches, well]}
                columns={7}
                cellOf={(node, size) => (
                    <View key={node.key} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
                        {node}
                    </View>
                )}
            />
            {tooClose && (
                <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }}>
                    <View style={{ width: 10, height: 10, borderRadius: 5, marginTop: 4, backgroundColor: COWORKER_STATE_COLOR[tooClose] }} />
                    <AppText variant="footnote" tone="muted" style={{ flex: 1 }}>
                        {t(`tooClose.${tooClose}`)}
                    </AppText>
                </View>
            )}
        </View>
    )
}

function MaterialChoices({ agentId, look, choose, disabled }: ChoicesProps) {
    const t = useTranslations('mobileCoworker.look')
    return (
        <Cells
            items={COWORKER_MATERIALS}
            columns={3}
            cellOf={(material, size) => (
                <Cell key={material} size={size} label={t(`materials.${material}`)} selected={(look.material ?? 'classic') === material} disabled={disabled} onPress={() => choose({ material })}>
                    <AgentBuddy agentId={agentId} look={{ ...look, material, sticker: undefined }} size={size * 0.78} animated={false} />
                </Cell>
            )}
        />
    )
}

function EyesChoices({ look, choose, disabled }: ChoicesProps) {
    const t = useTranslations('mobileCoworker.look')
    return (
        <Cells
            items={COWORKER_EYES}
            columns={5}
            cellOf={(eyes, size) => (
                <Cell key={eyes} size={size} label={t(`eyesOptions.${eyes}`)} selected={look.eyes === eyes} disabled={disabled} onPress={() => choose({ eyes })}>
                    <FaceSwatch look={{ ...look, eyes }} size={size - 10} />
                </Cell>
            )}
        />
    )
}

function MouthChoices({ look, choose, disabled }: ChoicesProps) {
    const t = useTranslations('mobileCoworker.look')
    return (
        <Cells
            items={COWORKER_MOUTHS}
            columns={5}
            cellOf={(mouth, size) => (
                <Cell key={mouth} size={size} label={t(`mouths.${mouth}`)} selected={look.mouth === mouth} disabled={disabled} onPress={() => choose({ mouth })}>
                    <FaceSwatch look={{ ...look, mouth }} size={size - 10} />
                </Cell>
            )}
        />
    )
}

type TabSection = 'color' | 'material' | 'face' | 'sticker'

// The sticker pages ask for their next page as the sheet holding them nears its end.
function useStickerPaging() {
    const [more, setMore] = useState(0)
    const onScroll = ({ nativeEvent: { layoutMeasurement, contentOffset, contentSize } }: NativeSyntheticEvent<NativeScrollEvent>) => {
        if (layoutMeasurement.height + contentOffset.y >= contentSize.height - NEAR_END) setMore(count => count + 1)
    }
    return { more, onScroll, scrollEventThrottle: 250 }
}

type LookActionsProps = { shown: CoworkerLook; draft: CoworkerLook | null; onChange: (look: CoworkerLook | null) => void; disabled?: boolean }

// Shuffle draws a face, a colour and a material and keeps the sticker; Default gives back the look
// hashed from the coworker's id.
export function LookActions({ shown, draft, onChange, disabled }: LookActionsProps) {
    const t = useTranslations('mobileCoworker.look')
    const change = (next: CoworkerLook | null) => {
        Haptics.selectionAsync()
        onChange(next)
    }
    const shuffle = () => change({ eyes: pick(COWORKER_EYES), mouth: pick(COWORKER_MOUTHS), color: pick(COWORKER_PALETTE), material: pick(COWORKER_MATERIALS), ...(shown.sticker && { sticker: shown.sticker }) })
    return (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            <Button label={t('shuffle')} symbol="refresh-cw" variant="secondary" size="sm" onPress={shuffle} disabled={disabled} />
            <Button label={t('reset')} symbol="history" variant="ghost" size="sm" onPress={() => change(null)} disabled={disabled || draft === null} />
        </View>
    )
}

type CoworkerLookChoicesProps = {
    agentId: string
    // The look shown, the draft or the hashed one.
    shown: CoworkerLook
    onChange: (look: CoworkerLook) => void
    iconSvgs: ReadonlyMap<string, string>
    onIconDrawn: (icon: string, svg: string) => void
    listIcons: (q: string, offset: number) => Promise<StickerIconPage>
    shrinkPicture: (base64: string) => Promise<CoworkerSticker>
    // Grows each time the sheet nears its end (useStickerPaging).
    more: number
    reading?: boolean
    disabled?: boolean
}

// The web's choices for a buddy, in tabs: its colour, its material, its eyes and mouth, the sticker
// on its top. Used by the Appearance sheet and by New coworker.
export function CoworkerLookChoices({ agentId, shown, onChange, iconSvgs, onIconDrawn, listIcons, shrinkPicture, more, reading, disabled }: CoworkerLookChoicesProps) {
    const t = useTranslations('mobileCoworker.look')
    const [tab, setTab] = useState<TabSection>('color')
    const change = (next: CoworkerLook) => {
        Haptics.selectionAsync()
        onChange(next)
    }
    const choices: ChoicesProps = { agentId, look: shown, choose: patch => change({ ...shown, ...patch }), disabled }
    const pickSticker = (sticker: CoworkerSticker | null, svg?: string) => {
        if (sticker?.kind === 'icon' && svg) onIconDrawn(sticker.icon, svg)
        const { sticker: _worn, ...rest } = shown
        change({ ...rest, ...(sticker && { sticker }) })
    }
    return (
        <>
            <SegmentedControl<TabSection>
                options={[
                    { value: 'color', label: t('color') },
                    { value: 'material', label: t('material') },
                    { value: 'face', label: t('face') },
                    { value: 'sticker', label: t('sticker') },
                ]}
                value={tab}
                onChange={setTab}
            />
            {reading && <SkeletonCells columns={7} count={14} />}
            {!reading && tab === 'color' && <ColorChoices {...choices} />}
            {!reading && tab === 'material' && <MaterialChoices {...choices} />}
            {!reading && tab === 'face' && (
                <View style={{ gap: spacing.lg }}>
                    <View style={{ gap: spacing.sm }}>
                        <ChoicesTitle>{t('eyes')}</ChoicesTitle>
                        <EyesChoices {...choices} />
                    </View>
                    <View style={{ gap: spacing.sm }}>
                        <ChoicesTitle>{t('mouth')}</ChoicesTitle>
                        <MouthChoices {...choices} />
                    </View>
                </View>
            )}
            {!reading && tab === 'sticker' && <CoworkerStickerChoices sticker={shown.sticker} iconSvgs={iconSvgs} onPick={pickSticker} listIcons={listIcons} shrinkPicture={shrinkPicture} more={more} disabled={disabled} />}
        </>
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

// A coworker's buddy, dressed with the web's choices. Nothing is saved until Save: the buddy above
// shows the look tried on.
export function CoworkerLookEditor({ agentId, look, iconSvg, listIcons, shrinkPicture, saving, disabled, onCancel, onSave }: CoworkerLookEditorProps) {
    const t = useTranslations('mobileCoworker.look')
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const reading = look === undefined
    const [draft, setDraft] = useState<CoworkerLook | null>(look ?? null)
    const [drawnIcons, setDrawnIcons] = useState<ReadonlyMap<string, string>>(new Map())
    // The icon it wears may be drawn after the sheet opened.
    const iconSvgs: ReadonlyMap<string, string> = look?.sticker?.kind === 'icon' && iconSvg ? new Map(drawnIcons).set(look.sticker.icon, iconSvg) : drawnIcons
    const paging = useStickerPaging()
    const shown = draft ?? hashedLook(agentId)
    const locked = disabled || saving
    const changed = JSON.stringify(draft) !== JSON.stringify(look ?? null)

    // Like every sheet of the app, one scroll view from the top, the header inside it.
    return (
        <ScrollView style={{ backgroundColor: theme.background }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" onScroll={paging.onScroll} scrollEventThrottle={paging.scrollEventThrottle} contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: insets.bottom + spacing.xl, gap: spacing.lg }}>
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
            <View style={{ alignItems: 'center', gap: spacing.md }}>
                <AgentBuddy agentId={agentId} look={reading ? undefined : previewOf(shown, iconSvgs)} size={120} />
                <LookActions shown={shown} draft={draft} onChange={setDraft} disabled={locked} />
            </View>
            <CoworkerLookChoices agentId={agentId} shown={shown} onChange={setDraft} iconSvgs={iconSvgs} onIconDrawn={(icon, svg) => setDrawnIcons(known => new Map(known).set(icon, svg))} listIcons={listIcons} shrinkPicture={shrinkPicture} more={paging.more} reading={reading} disabled={locked} />
        </ScrollView>
    )
}
